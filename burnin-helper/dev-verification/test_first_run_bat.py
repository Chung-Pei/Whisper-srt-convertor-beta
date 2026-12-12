"""
Checks for ..\\first-run.bat (開發證據，不屬於產品).

這個環境沒有 cmd.exe，所以這裡有兩層檢查，都直接讀「真的 first-run.bat」：
  1. 靜態檢查：編碼、換行、括號區塊、標籤、路徑變數是否加引號、引用的檔案是否存在。
  2. CMD 流程模擬器 CmdSim：只實作這個 .bat 用到的那一小撮語法，逐行跑真檔案，
     外部程式（powershell.exe、dotnet、choice）由情境腳本回傳退出碼。
     第 2 步（連網下載）只有 choice 回傳 1（明確按 Y）才會執行；其他任何值（N、0、255）都必須停止。
     遇到沒實作的語法就直接報錯，不會默默通過。
再對 .bat 做突變（刪掉檢查、改寫成有缺陷的寫法），確認這些檢查會失敗。

限制（也寫在 HANDOFF.md）：模擬器是「我對 CMD 行為的理解」，不是 CMD 本身。
cmd.exe、Windows PowerShell 5.1、chcp 65001 的中文顯示、choice 的真實按鍵行為、SmartScreen 都沒有真的執行過。
"""
import pathlib
import re
import shutil
import tempfile

import pytest

HERE = pathlib.Path(__file__).resolve().parent
PROJECT = HERE.parent
BAT_PATH = PROJECT / "first-run.bat"
STEP_SCRIPTS = ["run-tests.ps1", "pin-ffmpeg.ps1", "build.ps1"]


class SimError(Exception):
    pass


class Result:
    def __init__(self):
        self.out = []
        self.calls = []          # (script basename, args tuple)
        self.dotnet_calls = 0
        self.events = []         # ("choice", args) / ("ps", script basename) in the order they happened
        self.choice_args = []
        self.started = []        # start "" explorer.exe "<path>"
        self.pauses = 0
        self.exit_code = None
        self.fell_off_end = False
        self.final_cwd = None
        self.codepage_start = None
        self.codepage_end = None

    @property
    def text(self):
        return "\n".join(self.out)


def tokens(s):
    return [t[1:-1] if t.startswith('"') and t.endswith('"') and len(t) >= 2 else t
            for t in re.findall(r'"[^"]*"|\S+', s)]


class CmdSim:
    MAX_STEPS = 5000

    def __init__(self, bat_text, bat_dir, cwd, env, level, answers, codes, codepage=950):
        if "\r\n" not in bat_text:
            raise SimError("bat text has no CRLF")
        self.lines = bat_text.split("\r\n")
        self.bat_dir = pathlib.Path(bat_dir)
        self.cwd = pathlib.Path(cwd)
        self.env = {k.upper(): v for k, v in env.items()}
        self.level = level          # 目前的 ERRORLEVEL
        self.status = 0             # 最後一個命令的結束狀態（給 || 用）
        self.answers = list(answers)
        self.codes = codes          # 'dotnet' / script basename -> exit code
        self.stack = []
        self.env_stack = []
        self.res = Result()
        self.codepage = codepage            # console code page; chcp N changes it (the real one is per console window)
        self.res.codepage_start = codepage
        self.labels = {}
        for i, line in enumerate(self.lines):
            m = re.match(r"^:([A-Za-z0-9_]+)\s*$", line)
            if m:
                self.labels[m.group(1).lower()] = i

    # ---------- helpers
    def fs(self, p):
        pp = pathlib.Path(p.replace("\\", "/"))
        return pp if pp.is_absolute() else self.cwd / pp

    def expand(self, s):
        def rep(m):
            if m.group(0) == "%~dp0":
                return str(self.bat_dir) + "/"
            name = m.group(1)
            if name.upper() == "ERRORLEVEL":
                return str(self.level)
            if name.upper() == "CD":
                return str(self.cwd)
            return self.env.get(name.upper(), "")
        return re.sub(r"%~dp0|%([A-Za-z_][A-Za-z0-9_]*)%", rep, s)

    def out(self, text):
        self.res.out.append(text)

    def done(self, level, status=None):
        self.level = level
        self.status = level if status is None else status

    # ---------- main loop
    def run(self):
        pc = 0
        steps = 0
        while pc < len(self.lines):
            steps += 1
            if steps > self.MAX_STEPS:
                raise SimError("too many steps (loop?)")
            line = self.lines[pc].strip()
            pc += 1
            if not line or line.startswith(":"):
                continue
            if re.match(r"^rem(\s|$)", line, re.I):
                continue
            act = self.exec_line(line)
            if act is None:
                continue
            kind, val = act
            if kind == "goto":
                target = val.lower()
                if target == "eof":
                    self.res.exit_code = self.level
                    break
                if target not in self.labels:
                    raise SimError("goto target not found: " + val)
                pc = self.labels[target] + 1
            elif kind == "exit":
                self.res.exit_code = val
                break
        else:
            self.res.fell_off_end = True
            self.res.exit_code = self.level
        self.res.final_cwd = self.cwd
        self.res.codepage_end = self.codepage
        return self.res

    def exec_line(self, line):
        line = self.expand(line.lstrip("@"))
        if " || " in line:
            left, right = line.split(" || ", 1)
            act = self.exec_simple(left.strip())
            if act:
                return act
            if self.status != 0:
                return self.exec_simple(right.strip())
            return None
        return self.exec_simple(line)

    def exec_simple(self, s):
        silent = False
        m = re.search(r"\s+(>nul|2>&1)(\s+(>nul|2>&1))*\s*$", s)
        if m:
            s = s[:m.start()]
            silent = True

        m = re.match(r'^if\s+(not\s+)?exist\s+"([^"]*)"\s+(.+)$', s, re.I)
        if m:
            cond = self.fs(m.group(2)).exists()
            return self.exec_simple(m.group(3)) if cond != bool(m.group(1)) else None
        m = re.match(r'^if\s+(not\s+)?"([^"]*)"=="([^"]*)"\s+(.+)$', s, re.I)
        if m:
            cond = m.group(2) == m.group(3)
            return self.exec_simple(m.group(4)) if cond != bool(m.group(1)) else None
        m = re.match(r"^if\s+(not\s+)?defined\s+([A-Za-z_][A-Za-z0-9_]*)\s+(.+)$", s, re.I)
        if m:
            cond = m.group(2).upper() in self.env
            return self.exec_simple(m.group(3)) if cond != bool(m.group(1)) else None
        m = re.match(r"^if\s+errorlevel\s+(-?\d+)\s+(.+)$", s, re.I)
        if m:
            return self.exec_simple(m.group(2)) if self.level >= int(m.group(1)) else None
        if re.match(r"^if\b", s, re.I):
            raise SimError("unmodelled if: " + s)

        if s.startswith("("):
            raise SimError("parenthesised block is not modelled (and not allowed): " + s)

        first = s.split(None, 1)[0].lower() if s.split() else ""
        rest = s[len(first):].strip() if first else ""

        if first == "echo" or first.startswith("echo."):
            if first.startswith("echo."):
                text = s[5:]
            elif not rest:
                raise SimError("bare echo prints the echo state")
            else:
                text = rest if rest.lower() not in ("on", "off") else None
            if text is not None and not silent:
                self.out(text)
            self.done(self.level, 0)
            return None
        if first == "set":
            m = re.match(r'^"([^=]+)=(.*)"$', rest)
            if not m:
                raise SimError("unmodelled set: " + s)
            self.env[m.group(1).upper()] = m.group(2)
            self.status = 0
            return None
        if first == "setlocal":
            self.env_stack.append(dict(self.env))
            self.status = 0
            return None
        if first == "endlocal":
            if self.env_stack:
                self.env = self.env_stack.pop()
            self.status = 0
            return None
        if first == "title":
            self.status = 0
            return None
        if first == "chcp":
            if rest:
                if not re.fullmatch(r"[0-9]+", rest):
                    raise SimError("unmodelled chcp argument: " + s)
                self.codepage = int(rest)
            elif not silent:
                self.out("Active code page: %d" % self.codepage)
            self.status = 0
            return None
        if s == 'for /f "tokens=*" %%P in (\'chcp\') do for %%Q in (%%P) do set "WBH_OLDCP=%%Q"':
            # models the real output "Active code page: <n>": the LAST word of the output is the number
            self.env["WBH_OLDCP"] = str(self.codepage)
            self.status = 0
            return None
        if first == "pushd":
            target = self.fs(tokens(rest)[0])
            if target.is_dir():
                self.stack.append(self.cwd)
                self.cwd = target
                self.status = 0          # ERRORLEVEL 保守假設：成功時不一定清掉
                return None
            self.done(1)
            return None
        if first == "popd":
            if self.stack:
                self.cwd = self.stack.pop()
            self.status = 0
            return None
        if first == "type":
            f = self.fs(tokens(rest)[0])
            if f.is_file():
                data = f.read_bytes()
                self.out(data.decode("utf-8"))      # 嚴格解碼：不是 UTF-8 就報錯
                self.status = 0
            else:
                self.out("The system cannot find the file specified.")
                self.done(1)
            return None
        if first == "pause":
            self.res.pauses += 1
            self.out("Press any key to continue . . .")
            self.status = 0
            return None
        if first == "choice":
            if not self.answers:
                raise SimError("choice was called but the scenario has no answer")
            ans = self.answers.pop(0)
            self.out("choice: " + rest)
            self.res.events.append(("choice", rest))
            self.res.choice_args.append(rest)
            self.done(ans)
            return None
        if first == "dotnet":
            self.res.dotnet_calls += 1
            self.done(self.codes.get("dotnet", 0))
            return None
        if first == "start":
            t = tokens(rest)
            if len(t) != 3 or t[0] != "" or t[1].lower() != "explorer.exe":
                raise SimError("unmodelled start: " + s)
            self.res.started.append(t[2])
            self.status = 0
            return None
        if first == "goto":
            return ("goto", rest.lstrip(":"))
        if first == "exit":
            m = re.match(r"^/b(?:\s+(-?\d+))?$", rest, re.I)
            if not m:
                raise SimError("unmodelled exit: " + s)
            return ("exit", int(m.group(1)) if m.group(1) is not None else self.level)

        t = tokens(s)
        if t and t[0].lower().endswith("powershell.exe"):
            if not self.fs(t[0]).is_file():
                self.out("'%s' is not recognized as an internal or external command" % t[0])
                self.done(9009)
                return None
            if "-File" not in t or t.index("-File") + 1 >= len(t):
                raise SimError("powershell call without -File: " + s)
            script = t[t.index("-File") + 1]
            if not self.fs(script).is_file():
                self.out("script not found: " + script)
                self.done(64)
                return None
            base = script.replace("\\", "/").split("/")[-1]
            self.res.calls.append((base, tuple(t[1:])))
            self.res.events.append(("ps", base))
            code = self.codes.get(base, 0)
            if base == "build.ps1" and code == 0:
                (self.cwd / "dist").mkdir(exist_ok=True)     # 真的 build.ps1 成功時會建立 dist\
            self.done(code)
            return None
        raise SimError("unmodelled statement: " + s)


# ---------------------------------------------------------------- fixtures / scenarios
def read_bat():
    return BAT_PATH.read_bytes().decode("ascii")


def build_tree(td, remove=(), with_ps=True):
    """把真實檔案複製到一個含空白與括號的資料夾，模擬使用者解壓縮後的樣子。"""
    root = pathlib.Path(td) / "burnin helper (x86)"
    (root / "build" / "first-run-text").mkdir(parents=True)
    (root / "src" / "WhisperBurninHelper").mkdir(parents=True)
    for name in STEP_SCRIPTS:
        shutil.copy2(PROJECT / "build" / name, root / "build" / name)
    for f in (PROJECT / "build" / "first-run-text").iterdir():
        shutil.copy2(f, root / "build" / "first-run-text" / f.name)
    shutil.copy2(PROJECT / "src" / "WhisperBurninHelper" / "WhisperBurninHelper.csproj",
                 root / "src" / "WhisperBurninHelper" / "WhisperBurninHelper.csproj")
    win = pathlib.Path(td) / "Windows"
    if with_ps:
        ps = win / "System32" / "WindowsPowerShell" / "v1.0"
        ps.mkdir(parents=True)
        (ps / "powershell.exe").write_bytes(b"")
    for rel in remove:
        (root / rel).unlink()
    return root, win


def run_scenario(bat_text, *, codes=None, answers=(1,), level=0, remove=(), with_ps=True, other_cwd=False):
    with tempfile.TemporaryDirectory() as td:
        root, win = build_tree(td, remove=remove, with_ps=with_ps)
        cwd = root
        if other_cwd:
            cwd = pathlib.Path(td) / "elsewhere"
            cwd.mkdir()
        sim = CmdSim(bat_text, root, cwd, {"SystemRoot": str(win)}, level, answers, codes or {})
        res = sim.run()
        res.root = root
        res.start_cwd = cwd
        res.texts = {f.name: f.read_bytes().decode("utf-8") for f in (root / "build" / "first-run-text").iterdir()}
        return res


def good_args(script):
    base = ("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "build\\" + script)
    if script == "pin-ffmpeg.ps1":
        return base + ("-WriteDerivedHashes",)      # measured only from a zip that already matched the pin
    return base


def common(res, p, tag, exit_code):
    if res.fell_off_end:
        p.append("%s: batch fell off the end" % tag)
    if res.exit_code != exit_code:
        p.append("%s: exit code %r, expected %r" % (tag, res.exit_code, exit_code))
    if res.final_cwd != res.start_cwd:
        p.append("%s: cwd not restored by popd" % tag)
    if res.codepage_end != res.codepage_start:
        p.append("%s: console code page left at %r (was %r)" % (tag, res.codepage_end, res.codepage_start))


def sc_success(text, tag="all_success", **kw):
    p = []
    res = run_scenario(text, **kw)
    common(res, p, tag, 0)
    expected = [(s, good_args(s)) for s in STEP_SCRIPTS]
    if res.calls != expected:
        p.append("%s: calls %r" % (tag, res.calls))
    if len(res.started) != 1 or not res.started[0].endswith("dist"):
        p.append("%s: explorer start %r" % (tag, res.started))
    if res.pauses != 1:
        p.append("%s: pauses=%d" % (tag, res.pauses))
    for needle in ("Step 1 of 3", "Step 2 of 3", "Step 3 of 3", res.texts["intro.txt"].strip(), res.texts["done.txt"].strip()):
        if needle not in res.text:
            p.append("%s: output lacks %r" % (tag, needle[:30]))
    # consent: the question was asked exactly once, with no timeout and no default, and BEFORE any download step
    if len(res.choice_args) != 1:
        p.append("%s: choice asked %d times" % (tag, len(res.choice_args)))
    elif re.search(r"(^|\s)/[tTdD](\s|$)", res.choice_args[0]):
        p.append("%s: choice has a timeout or default" % tag)
    order = [e[1] if e[0] == "ps" else "<choice>" for e in res.events]
    if order != ["run-tests.ps1", "<choice>", "pin-ffmpeg.ps1", "build.ps1"]:
        p.append("%s: event order %r (the question must come before pin-ffmpeg.ps1 and build.ps1)" % (tag, order))
    if "[FAILED]" in res.text or "[ERROR]" in res.text:
        p.append("%s: unexpected error text" % tag)
    return p


def sc_step_fail(text, step, code, tag):
    names = {1: "run-tests.ps1", 2: "pin-ffmpeg.ps1", 3: "build.ps1"}
    p = []
    res = run_scenario(text, codes={names[step]: code})
    common(res, p, tag, 1)
    if res.calls != [(s, good_args(s)) for s in STEP_SCRIPTS[:step]]:
        p.append("%s: calls %r" % (tag, res.calls))
    if "[FAILED] Step %d of 3" % step not in res.text:
        p.append("%s: no FAILED line" % tag)
    if res.texts["failed.txt"].strip() not in res.text:
        p.append("%s: failed.txt not shown" % tag)
    if res.started:
        p.append("%s: explorer must not start" % tag)
    if res.pauses != 1:
        p.append("%s: pauses=%d" % (tag, res.pauses))
    return p


def sc_declined(text, tag, answer):
    """Anything but an explicit Y (1) must stop before any download step and must not reach build.ps1."""
    p = []
    res = run_scenario(text, answers=(answer,))
    common(res, p, tag, 1)
    if res.calls != [("run-tests.ps1", good_args("run-tests.ps1"))]:
        p.append("%s: calls %r (only the offline unit tests may run)" % (tag, res.calls))
    if "[STOPPED]" not in res.text or res.texts["declined.txt"].strip() not in res.text:
        p.append("%s: stop message missing" % tag)
    if "Step 3 of 3" in res.text:
        p.append("%s: step 3 header was printed" % tag)
    if res.started:
        p.append("%s: explorer must not start" % tag)
    if res.pauses != 1:
        p.append("%s: pauses=%d" % (tag, res.pauses))
    return p


def sc_no_dotnet(text):
    p = []
    res = run_scenario(text, codes={"dotnet": 9009})
    common(res, p, "no_dotnet", 1)
    if res.calls:
        p.append("no_dotnet: a PowerShell step ran")
    if "[ERROR] The .NET SDK" not in res.text or res.texts["no-dotnet.txt"].strip() not in res.text:
        p.append("no_dotnet: help text missing")
    return p


def sc_no_ps(text):
    p = []
    res = run_scenario(text, with_ps=False)
    common(res, p, "no_ps", 1)
    if res.calls or res.dotnet_calls:
        p.append("no_ps: something ran")
    if "[ERROR] Windows PowerShell" not in res.text:
        p.append("no_ps: message missing")
    return p


def sc_layout(text, tag, remove):
    p = []
    res = run_scenario(text, remove=remove)
    common(res, p, tag, 1)
    if res.calls or res.dotnet_calls:
        p.append("%s: something ran although a file is missing" % tag)
    if "[ERROR] The build scripts" not in res.text:
        p.append("%s: layout message missing" % tag)
    return p


def sc_stale_errorlevel(text):
    return sc_success(text, tag="stale_errorlevel", level=5)


def sc_other_cwd(text):
    return sc_success(text, tag="other_cwd", other_cwd=True)


SCENARIOS = {
    "all_success": lambda t: sc_success(t),
    "step1_fail": lambda t: sc_step_fail(t, 1, 1, "step1_fail"),
    "step1_negative_code": lambda t: sc_step_fail(t, 1, -1, "step1_negative_code"),
    "step2_fail": lambda t: sc_step_fail(t, 2, 1, "step2_fail"),
    "step3_fail": lambda t: sc_step_fail(t, 3, 1, "step3_fail"),
    "declined_N": lambda t: sc_declined(t, "declined_N", 2),
    "choice_error_0": lambda t: sc_declined(t, "choice_error_0", 0),
    "choice_error_255": lambda t: sc_declined(t, "choice_error_255", 255),
    "no_dotnet": sc_no_dotnet,
    "no_powershell": sc_no_ps,
    "layout_missing_build": lambda t: sc_layout(t, "layout_missing_build", ["build/build.ps1"]),
    "layout_missing_intro": lambda t: sc_layout(t, "layout_missing_intro", ["build/first-run-text/intro.txt"]),
    "stale_errorlevel": sc_stale_errorlevel,
    "other_cwd": sc_other_cwd,
}


# ---------------------------------------------------------------- static checks
LABEL_RE = re.compile(r"^:([A-Za-z0-9_]+)\s*$")
PATH_VARS = ("WBH_PS", "WBH_TXT", "CD", "~dp0", "SystemRoot")


def static_problems(text_bytes):
    p = []
    if text_bytes.startswith(b"\xef\xbb\xbf"):
        p.append("static: BOM at start")
    if any(b > 127 for b in text_bytes):
        p.append("static: non-ASCII byte in the BAT")
    if re.search(rb"(?<!\r)\n", text_bytes) or re.search(rb"\r(?!\n)", text_bytes):
        p.append("static: bare LF or bare CR (CRLF only)")
    if not text_bytes.endswith(b"\r\n"):
        p.append("static: last line has no CRLF")
    text = text_bytes.decode("latin-1")
    lines = text.split("\r\n")
    if max(len(l) for l in lines) > 8000:
        p.append("static: a line is longer than 8000 characters")
    if "!" in text:
        p.append("static: '!' present (delayed expansion is off)")

    labels = {}
    for i, l in enumerate(lines):
        m = LABEL_RE.match(l)
        if m:
            labels[m.group(1).lower()] = i
    gotos = set()
    for i, l in enumerate(lines):
        s = l.strip()
        if re.match(r"^rem(\s|$)", s, re.I):
            continue
        if s.endswith("(") or s.startswith(")") or re.search(r"\bif\b.*\(\s*$", s, re.I):
            p.append("static: parenthesised block at line %d" % (i + 1))
        for m in re.finditer(r"\bgoto\s+:?([A-Za-z0-9_]+)", s, re.I):
            t = m.group(1).lower()
            gotos.add(t)
            if t not in labels and t != "eof":
                p.append("static: goto target missing: %s" % t)
        for var in PATH_VARS:
            for m in re.finditer(r"%" + re.escape(var) + r"%", s) if var != "~dp0" else re.finditer(r"%~dp0", s):
                if s[:m.start()].count('"') % 2 == 0:
                    p.append("static: %%%s%% outside double quotes at line %d" % (var, i + 1))
    for name in labels:
        if name not in gotos:
            p.append("static: label never used: %s" % name)
    for name, i in labels.items():
        if re.match(r"(fail|err|end|declined)", name):
            j = i - 1
            while j >= 0 and not lines[j].strip():
                j -= 1
            prev = lines[j].strip().lower()
            if not (prev.startswith("goto ") or prev.startswith("exit /b")):
                p.append("static: label %s is reachable by fall-through (previous line: %s)" % (name, prev))
    if not lines[-2 if lines[-1] == "" else -1].strip().lower().startswith("exit /b"):
        p.append("static: the file does not end with exit /b")

    # consent: a timeout or default answer on choice is forbidden; the download steps come after the consent check
    for i, l in enumerate(lines):
        s = l.strip()
        if re.match(r"^choice\b", s, re.I) and re.search(r"\s/[tTdD]\b", s):
            p.append("static: choice has a timeout or default at line %d" % (i + 1))
    idx_check = next((i for i, l in enumerate(lines) if re.match(r'^if\s+not\s+"%ANS%"=="1"\s+goto\s+:declined\s*$', l.strip(), re.I)), -1)
    idx_pin = next((i for i, l in enumerate(lines) if "build\\pin-ffmpeg.ps1" in l and "-File" in l), -1)
    idx_build = next((i for i, l in enumerate(lines) if "build\\build.ps1" in l and "-File" in l), -1)
    if idx_check < 0:
        p.append('static: the consent check (if not "%ANS%"=="1" goto :declined) is missing')
    elif not (idx_check < idx_pin and idx_check < idx_build):
        p.append("static: a download step comes before the consent check")
    if idx_pin >= 0 and "-WriteDerivedHashes" not in lines[idx_pin]:
        p.append("static: the pin step must pass -WriteDerivedHashes (ffprobe hash is derived from the verified zip)")

    # the question must say that step 2 may write measured hashes into the pin file (only empty fields)
    idx_choice = next((i for i, l in enumerate(lines) if re.match(r"^choice\b", l.strip(), re.I)), -1)
    idx_hint = next((i for i, l in enumerate(lines) if re.match(r"^echo\b", l.strip(), re.I)
                     and re.search(r"\bwrite\b.*ffmpeg-pin\.json", l)), -1)
    if idx_hint < 0 or (idx_choice >= 0 and idx_hint > idx_choice):
        p.append("static: the text before the choice must mention that step 2 may write ffmpeg-pin.json")

    # console code page: remembered before chcp 65001, restored before every exit /b (and before endlocal drops the variable)
    restore = "if defined wbh_oldcp chcp %wbh_oldcp% >nul"
    idx_cap = next((i for i, l in enumerate(lines) if l.strip().lower().startswith('for /f "tokens=*" %%p in (\'chcp\')')), -1)
    idx_chcp = next((i for i, l in enumerate(lines) if re.match(r"^chcp\s+65001\b", l.strip(), re.I)), -1)
    if idx_cap < 0 or idx_chcp < 0 or idx_cap > idx_chcp:
        p.append("static: the old code page must be remembered before chcp 65001")
    for i, l in enumerate(lines):
        if not re.match(r"^exit\s+/b\b", l.strip(), re.I):
            continue
        j = i - 1
        r_idx = e_idx = -1
        while j >= 0 and not LABEL_RE.match(lines[j]):
            sj = lines[j].strip().lower()
            if sj == restore and r_idx < 0:
                r_idx = j
            if sj == "endlocal" and e_idx < 0:
                e_idx = j
            j -= 1
        if r_idx < 0 or (e_idx >= 0 and r_idx > e_idx):
            p.append("static: exit /b at line %d does not restore the console code page before endlocal" % (i + 1))

    for m in re.finditer(r'type\s+"%WBH_TXT%\\([^"]+)"', text):
        f = PROJECT / "build" / "first-run-text" / m.group(1)
        if not f.is_file():
            p.append("static: type target missing: " + m.group(1))
    for name in STEP_SCRIPTS:
        if "build\\" + name not in text:
            p.append("static: the BAT never calls build\\" + name)
        src = (PROJECT / "build" / name).read_text(encoding="utf-8")
        if "Mandatory" in src:
            p.append("static: %s has a mandatory parameter but the BAT passes none" % name)
    return p


def text_file_problems():
    p = []
    d = PROJECT / "build" / "first-run-text"
    for name in ("intro.txt", "failed.txt", "no-dotnet.txt", "done.txt", "declined.txt"):
        raw = (d / name).read_bytes()
        if raw.startswith(b"\xef\xbb\xbf"):
            p.append(name + ": BOM")
        try:
            t = raw.decode("utf-8")
        except UnicodeDecodeError:
            p.append(name + ": not UTF-8")
            continue
        if not re.search(r"[一-鿿]", t):
            p.append(name + ": no Chinese text")
        if re.search(r"(?<!\r)\n", t):
            p.append(name + ": bare LF")
    # P0-03: the intro must warn that this is a developer tool, that it downloads, and that only Y downloads
    intro = (d / "intro.txt").read_bytes().decode("utf-8")
    for needle in ("開發者", "不是給一般使用者", "連網", "按 Y", "先驗證、後執行", "ffmpeg-pin-evidence.md", "ffmpeg-pin.json"):
        if needle not in intro:
            p.append("intro.txt lacks %r" % needle)
    failed = (d / "failed.txt").read_bytes().decode("utf-8")
    for needle in ("STOPPED", "SHA-256 mismatch", "build\\cache"):
        if needle not in failed:
            p.append("failed.txt lacks %r" % needle)
    return p


# ---------------------------------------------------------------- tests
def test_static_checks_on_the_real_bat():
    assert static_problems(BAT_PATH.read_bytes()) == []


def test_text_files():
    assert text_file_problems() == []


@pytest.mark.parametrize("name", sorted(SCENARIOS))
def test_scenario_on_the_real_bat(name):
    assert SCENARIOS[name](read_bat()) == []


def mutate_remove_line(needle):
    def f(t):
        assert t.count(needle) == 1, needle
        return t.replace(needle + "\r\n", "")
    return f


def mutate_replace(old, new):
    def f(t):
        assert t.count(old) == 1, old
        return t.replace(old, new)
    return f


STEP1_CHECK = 'if not "%RC%"=="0" goto :fail1'
MUTATIONS = [
    ("step1_check_removed", mutate_remove_line(STEP1_CHECK), "step1_fail"),
    ("step1_errorlevel_style", mutate_replace(STEP1_CHECK, "if errorlevel 1 goto :fail1"), "step1_negative_code"),
    ("pushd_uses_errorlevel", mutate_replace('pushd "%~dp0" || goto :err_cd', 'pushd "%~dp0"\r\nif errorlevel 1 goto :err_cd'), "stale_errorlevel"),
    ("label_removed", mutate_replace("\r\n:fail2\r\n", "\r\n"), "goto target missing"),
    ("end_fail_falls_through", mutate_replace("popd\r\nendlocal\r\nexit /b 1\r\n\r\n:err_cd", "popd\r\nendlocal\r\n\r\n:err_cd"), "fall-through"),
    ("non_ascii_char", mutate_replace("echo Step 2 and step 3 DOWNLOAD", "echo 字 Step 2 and step 3 DOWNLOAD"), "non-ASCII"),
    ("bare_lf", mutate_replace("setlocal EnableExtensions DisableDelayedExpansion\r\n", "setlocal EnableExtensions DisableDelayedExpansion\n"), "bare LF"),
    ("layout_check_removed", mutate_remove_line('if not exist "build\\build.ps1" goto :err_layout'), "layout_missing_build"),
    ("consent_check_removed", mutate_remove_line('if not "%ANS%"=="1" goto :declined'), "declined_N"),
    ("consent_only_n_stops", mutate_replace('if not "%ANS%"=="1" goto :declined', "if errorlevel 2 goto :declined"), "choice_error_0"),
    ("timeout_default_yes_returns", mutate_replace('choice /c YN /m "Download', 'choice /c YN /t 15 /d Y /m "Download'), "timeout or default"),
    ("pin_without_derived_switch", mutate_replace(' -File "build\\pin-ffmpeg.ps1" -WriteDerivedHashes', ' -File "build\\pin-ffmpeg.ps1"'), "-WriteDerivedHashes"),
    ("download_before_question", mutate_replace('choice /c YN /m "Download and verify ffmpeg now"\r\nset "ANS=%ERRORLEVEL%"\r\nif not "%ANS%"=="1" goto :declined\r\n', ''), "consent check"),
    ("codepage_restore_removed_in_end_fail",
     mutate_replace("pause\r\n" + "if defined WBH_OLDCP chcp %WBH_OLDCP% >nul" + "\r\npopd\r\nendlocal\r\nexit /b 1\r\n", "pause\r\npopd\r\nendlocal\r\nexit /b 1\r\n"), "console code page left"),
    ("codepage_restore_after_endlocal",
     mutate_replace("if defined WBH_OLDCP chcp %WBH_OLDCP% >nul" + "\r\npopd\r\nendlocal\r\nexit /b 1\r\n", "popd\r\nendlocal\r\nif defined WBH_OLDCP chcp %WBH_OLDCP% >nul\r\nexit /b 1\r\n"), "before endlocal"),
    ("codepage_never_captured",
     mutate_remove_line('for /f "tokens=*" %%P in (\'chcp\') do for %%Q in (%%P) do set "WBH_OLDCP=%%Q"'), "code page"),
    ("pin_file_hint_removed",
     mutate_remove_line("echo Step 2 may also write the exe hashes it measured into build\\ffmpeg-pin.json, only into fields that are still empty."), "ffmpeg-pin.json"),
    ("unquoted_path_var", mutate_replace('type "%WBH_TXT%\\done.txt"', "type %WBH_TXT%\\done.txt"), "outside double quotes"),
]


def all_problems(text):
    probs = static_problems(text.encode("utf-8"))
    for name, fn in SCENARIOS.items():
        try:
            probs += fn(text)
        except SimError as e:
            probs.append("%s: SimError %s" % (name, e))
    return probs


@pytest.mark.parametrize("name,mutate,expect", MUTATIONS, ids=[m[0] for m in MUTATIONS])
def test_mutation_is_detected(name, mutate, expect):
    """負向對照：把檢查拿掉或寫成有缺陷的形式，上面的檢查必須失敗，而且是因為預期的原因。"""
    probs = all_problems(mutate(read_bat()))
    assert probs, "mutation %s went unnoticed" % name
    assert any(expect in x for x in probs), "mutation %s flagged, but not for %r: %r" % (name, expect, probs[:3])
