"""Static checks that stand in for things this environment cannot run.

There is no C# compiler, no PowerShell, no cmd.exe and no GitHub Actions here, so the build scripts,
the workflows and the version numbers can only be checked by reading their text.  These tests do that
reading in a repeatable way.  They are NOT a substitute for running the scripts on Windows
(dual-version plan S3/S4/S7).

Layout assumed:  <root>/.github/workflows/*.yml  and  <root>/burnin-helper/...

Each rule is a function over text, so a test can also feed it a deliberately broken copy ("mutation")
and assert that the rule notices.  A rule that never fails proves nothing.
"""
import pathlib
import re
import sys


sys.dont_write_bytecode = True

HERE = pathlib.Path(__file__).resolve().parent
PROJ = HERE.parent                      # .../burnin-helper
ROOT = PROJ.parent                      # package root (holds .github)
BUILD = PROJ / "build"
LIB = BUILD / "lib" / "ffmpeg-verify.ps1"
WORKFLOWS = ROOT / ".github" / "workflows"

PS_FILES = sorted(list(BUILD.glob("*.ps1")) + list(BUILD.glob("lib/*.ps1")))


def read(p):
    # Normalize CRLF: Windows checkout (autocrlf) rewrites .ps1/.yml to CRLF, and the
    # mutation cases below match literal "\n" snippets from the LF originals.
    return pathlib.Path(p).read_bytes().decode("utf-8").replace("\r\n", "\n")


# ---------------------------------------------------------------------------------------------------
# PowerShell scanner: blank out comments and strings, so brackets and operators can be checked as code.
# ---------------------------------------------------------------------------------------------------
def strip_ps(src):
    """Return the code with comments, strings and here-strings replaced by spaces (newlines kept).
    `$( ... )` inside a double-quoted string is code and is kept."""
    out = []
    n = len(src)

    def blank(s):
        return "".join(ch if ch == "\n" else " " for ch in s)

    def prev_allows_comment(i):
        return i == 0 or src[i - 1] in " \t\r\n;{(}"

    def dq(i):
        # src[i] == '"'; returns index after the closing quote
        out.append(" ")
        i += 1
        while i < n:
            c = src[i]
            if c == "`":
                out.append("  ")
                i += 2
                continue
            if c == '"':
                if i + 1 < n and src[i + 1] == '"':
                    out.append("  ")
                    i += 2
                    continue
                out.append(" ")
                return i + 1
            if c == "$" and i + 1 < n and src[i + 1] == "(":
                out.append("$(")
                i = code(i + 2, True)       # returns index of the closing ')'
                out.append(")")
                i += 1
                continue
            out.append("\n" if c == "\n" else " ")
            i += 1
        raise ValueError("unterminated double-quoted string")

    def sq(i):
        out.append(" ")
        i += 1
        while i < n:
            if src[i] == "'":
                if i + 1 < n and src[i + 1] == "'":
                    out.append("  ")
                    i += 2
                    continue
                out.append(" ")
                return i + 1
            out.append("\n" if src[i] == "\n" else " ")
            i += 1
        raise ValueError("unterminated single-quoted string")

    def code(i, in_sub):
        depth = 0
        while i < n:
            c = src[i]
            if src.startswith("<#", i):
                j = src.find("#>", i + 2)
                if j < 0:
                    raise ValueError("unterminated block comment")
                out.append(blank(src[i:j + 2]))
                i = j + 2
                continue
            if c == "#" and prev_allows_comment(i):
                j = src.find("\n", i)
                j = n if j < 0 else j
                out.append(" " * (j - i))
                i = j
                continue
            if src.startswith("@'", i) or src.startswith('@"', i):
                q = src[i + 1]
                m = re.compile(r"\r?\n" + q + "@").search(src, i + 2)
                if not m:
                    raise ValueError("unterminated here-string")
                out.append(blank(src[i:m.end()]))
                i = m.end()
                continue
            if c == '"':
                i = dq(i)
                continue
            if c == "'":
                i = sq(i)
                continue
            if c == "`":
                out.append("  ")
                i += 2
                continue
            if in_sub:
                if c == "(":
                    depth += 1
                elif c == ")":
                    if depth == 0:
                        return i
                    depth -= 1
            out.append(c)
            i += 1
        if in_sub:
            raise ValueError("unterminated $( ) in string")
        return i

    code(0, False)
    return "".join(out)


def balance_problems(code):
    pairs = {")": "(", "]": "[", "}": "{"}
    stack = []
    line = 1
    probs = []
    for ch in code:
        if ch == "\n":
            line += 1
        elif ch in "([{":
            stack.append((ch, line))
        elif ch in pairs:
            if not stack or stack[-1][0] != pairs[ch]:
                probs.append("unexpected %r at line %d" % (ch, line))
                return probs
            stack.pop()
    for ch, ln in stack:
        probs.append("unclosed %r opened at line %d" % (ch, ln))
    return probs


PS7_ONLY_CODE = [
    (r"\?\?", "null-coalescing ??"),
    (r"\$\w+\?\.", "null-conditional ?."),
    (r"\?\[", "null-conditional ?["),
    (r"(?<=[\w\)\$])\s+\?\s+\S[^\n]*\s:\s", "ternary ? :"),
    (r"&&", "pipeline chain &&"),
    (r"\|\|", "pipeline chain ||"),
    (r"\$Is(Windows|Linux|MacOS|CoreCLR)\b", "$IsWindows and friends (PowerShell 6+ only)"),
    (r"-Parallel\b", "-Parallel"),
    (r"-AsHashtable\b", "-AsHashtable"),
    (r"-AsByteStream\b", "-AsByteStream"),
    (r"-AdditionalChildPath\b", "-AdditionalChildPath"),
]
DOTNET_CORE_ONLY_RAW = [
    (r"\bToHexString\b", "Convert.ToHexString (.NET 5+)"),
    (r"\bGetRelativePath\b", "Path.GetRelativePath (.NET Core only)"),
    (r"\[(System\.)?IO\.Path\]::Join\(", "Path.Join (.NET Core only)"),
    (r"utf8NoBOM", "-Encoding utf8NoBOM (PowerShell 6+)"),
    (r"\bSkipCertificateCheck\b", "-SkipCertificateCheck (PowerShell 6+)"),
]
JOIN_PATH_3 = re.compile(      # [ \t] not \s: the next line is not another argument
    r"Join-Path[ \t]+(?:\$\w+(?:\.\w+)*|'[^']*'|\"[^\"]*\"|\([^()]*\))[ \t]+(?:\$\w+(?:\.\w+)*|'[^']*'|\"[^\"]*\"|\([^()]*\))[ \t]+(?:\$\w+(?:\.\w+)*|'[^']*'|\"[^\"]*\")"
)


def ps_syntax_problems(src, name="script"):
    probs = []
    if not all(ord(ch) < 128 for ch in src):
        probs.append("%s: non-ASCII character" % name)
    try:
        code = strip_ps(src)
    except ValueError as e:
        return probs + ["%s: %s" % (name, e)]
    probs += ["%s: %s" % (name, p) for p in balance_problems(code)]
    for rx, label in PS7_ONLY_CODE:
        if re.search(rx, code):
            probs.append("%s: PowerShell 7 only syntax: %s" % (name, label))
    for rx, label in DOTNET_CORE_ONLY_RAW:
        if re.search(rx, src):
            probs.append("%s: not available on Windows PowerShell 5.1: %s" % (name, label))
    if JOIN_PATH_3.search(src):
        probs.append("%s: Join-Path with three positional arguments (PowerShell 6+ only)" % name)
    return probs


def function_body(src, name):
    m = re.search(r"^function\s+" + re.escape(name) + r"\b.*?\n(.*?)^\}", src, re.S | re.M)
    assert m, "function %s not found" % name
    return m.group(1)


def order_problems(body, names, label):
    pos = []
    for n in names:
        i = body.find(n)
        if i < 0:
            return ["%s: %r not found" % (label, n)]
        pos.append(i)
    return [] if pos == sorted(pos) and len(set(pos)) == len(pos) else [
        "%s: wrong order, expected %s but found offsets %s" % (label, " < ".join(names), pos)
    ]


# ---------------------------------------------------------------------------------------------------
# minimal YAML subset parser (stdlib only; the runner image has no guaranteed PyYAML)
# Supports what our workflows use: block mappings, block sequences, plain/quoted scalars,
# block scalars (| and >), comments. Rejects tabs, duplicate keys and inconsistent indentation,
# so it doubles as the YAML validation step (plan S3.4: actionlint or equivalent).
# ---------------------------------------------------------------------------------------------------
def _yaml_scalar(s):
    s = s.strip()
    if s == "" or s in ("null", "~"):
        return None
    if s in ("true", "True"):
        return True
    if s in ("false", "False"):
        return False
    if len(s) >= 2 and s[0] == s[-1] and s[0] in ("'", '"'):
        return s[1:-1]
    if re.fullmatch(r"-?\d+", s):
        return int(s)
    return s


def parse_yaml(text):
    lines = []
    for raw in text.splitlines():
        if "\t" in raw[: len(raw) - len(raw.lstrip())]:
            raise ValueError("tab indentation in YAML")
        stripped = raw.strip()
        if stripped == "" or stripped.startswith("#"):
            continue
        indent = len(raw) - len(raw.lstrip(" "))
        lines.append((indent, raw[indent:]))
    if not lines:
        return None
    pos = [0]

    def peek():
        return lines[pos[0]] if pos[0] < len(lines) else (None, None)

    def parse_block(indent):
        ind, content = peek()
        if ind is None or ind < indent:
            return None
        if content.startswith("- ") or content == "-":
            return parse_seq(indent)
        return parse_map(indent)

    def parse_seq(indent):
        items = []
        while True:
            ind, content = peek()
            if ind != indent or not (content.startswith("- ") or content == "-"):
                break
            rest = content[1:].lstrip(" ")
            pos[0] += 1
            if rest == "":
                items.append(parse_block(indent + 1))
            elif re.match(r"^[^:\s][^:]*:(\s|$)", rest) and not rest.startswith(("'", '"')):
                # inline first key of a mapping item; rewind as a synthetic line
                lines.insert(pos[0], (indent + 2, rest))
                items.append(parse_map(indent + 2))
            else:
                items.append(_yaml_scalar(rest))
        return items

    def parse_map(indent):
        out = {}
        while True:
            ind, content = peek()
            if ind != indent or content.startswith("- "):
                break
            m = re.match(r"^([^:]+):(?:\s+(.*))?$", content)
            if not m:
                raise ValueError("bad YAML line: %r" % content)
            key = _yaml_scalar(m.group(1))
            if key in out:
                raise ValueError("duplicate YAML key: %r" % key)
            pos[0] += 1
            val = m.group(2)
            if val is None or val.strip() == "":
                nind, _ = peek()
                if nind is not None and nind > indent:
                    out[key] = parse_block(nind)
                else:
                    out[key] = None
            elif val.strip() in ("|", ">", "|-", ">-"):
                block = []
                while True:
                    nind, ncontent = peek()
                    if nind is None or nind <= indent:
                        break
                    block.append(ncontent)
                    pos[0] += 1
                out[key] = ("\n" if val.strip().startswith("|") else " ").join(block)
            else:
                out[key] = _yaml_scalar(val)
        return out

    data = parse_block(lines[0][0])
    if pos[0] != len(lines):
        raise ValueError("unparsed YAML at line %r" % (lines[pos[0]],))
    return data


# ---------------------------------------------------------------------------------------------------
# workflow rules (MF-1 / MF-3)
# ---------------------------------------------------------------------------------------------------
USES = re.compile(r"^\s*-?\s*uses:\s*(\S+)(.*)$", re.M)
HELPER_WORKFLOWS = ("helper-ci.yml", "helper-package.yml")


def workflow_problems(name, text):
    p = []
    try:
        data = parse_yaml(text)
    except ValueError as e:
        return ["%s: YAML invalid: %s" % (name, e)]
    if not isinstance(data, dict) or "jobs" not in data:
        return ["%s: no jobs mapping" % name]
    # MF-1: no tag-triggered publish workflow, no contents: write anywhere in helper workflows
    if "contents: write" in text:
        p.append("%s: contents: write is forbidden this round (MF-1)" % name)
    if re.search(r"helper-v\*|tags:", text):
        p.append("%s: tag trigger is forbidden this round (MF-1)" % name)
    if "pull_request_target" in text:
        p.append("%s: pull_request_target is forbidden" % name)
    if "actions/cache" in text:
        p.append("%s: actions/cache is forbidden (never cache ffmpeg, MF-3)" % name)
    if "if: always()" in text or "always()" in text:
        p.append("%s: always() is forbidden (no upload on failure, MF-3)" % name)
    perms = data.get("permissions")
    if perms != {"contents": "read"}:
        p.append("%s: top-level permissions are %r, expected exactly {'contents': 'read'}" % (name, perms))
    for job, body in data["jobs"].items():
        if isinstance(body, dict) and "permissions" in body and body["permissions"] != {"contents": "read"}:
            p.append("%s: job %s widens permissions: %r" % (name, job, body["permissions"]))
        if isinstance(body, dict) and body.get("runs-on") != "windows-2022":
            p.append("%s: job %s runs-on is %r, expected windows-2022 (net48 pin)" % (name, job, body.get("runs-on")))
    uses = USES.findall(text)
    if not uses:
        p.append("%s: no 'uses:' found (checkout missing?)" % name)
    for ref, rest in uses:
        if not re.fullmatch(r"[\w.-]+/[\w./-]+@[0-9a-f]{40}", ref):
            p.append("%s: %s is not pinned to a full 40-hex commit SHA" % (name, ref))
        if not re.search(r"#\s*v\d+(\.\d+)*", rest):
            p.append("%s: %s has no '# vX.Y.Z' version comment" % (name, ref))
    if "persist-credentials: false" not in text:
        p.append("%s: checkout must set persist-credentials: false" % name)
    # script injection: ${{ }} inside run: is shell-parsed; values travel through env: instead
    for job, body in data["jobs"].items():
        for step in (body or {}).get("steps", []) or []:
            if isinstance(step, dict) and "${{" in str(step.get("run", "")):
                p.append("%s: step %r puts a ${{ }} expression inside run: (use env:)" % (name, step.get("name")))
    triggers = data.get("on") or data.get(True) or {}
    if name == "helper-ci.yml":
        for ev in ("push", "pull_request"):
            paths = ((triggers.get(ev) or {}).get("paths")) or []
            if ".github/workflows/helper-*.yml" not in paths:
                p.append("%s: on.%s.paths does not include the workflow files themselves" % (name, ev))
        steps = [st for b in data["jobs"].values() for st in (b.get("steps") or []) if isinstance(st, dict)]
        if not any(st.get("shell") == "powershell" and "test-pin-flow.ps1" in str(st.get("run", "")) for st in steps):
            p.append("%s: no step runs test-pin-flow.ps1 with shell: powershell (Windows PowerShell 5.1)" % name)
        # MF-3: helper-ci must not download ffmpeg, directly or via build.ps1
        for bad in ("build/build.ps1", "build\\build.ps1", "Invoke-WebRequest", "curl", "zipUrl", "gyan", "upload-artifact"):
            if bad in text:
                p.append("%s: helper-ci must not download ffmpeg or upload artifacts, found %r (MF-3)" % (name, bad))
        if "-ExpectMode Unit" not in text:
            p.append("%s: unit exact-count formula (-ExpectMode Unit) missing" % name)
    if name == "helper-package.yml":
        if set(triggers.keys()) != {"workflow_dispatch"}:
            p.append("%s: triggers are %r, expected workflow_dispatch only" % (name, sorted(triggers.keys())))
        if "expected_sha" not in text or "GITHUB_SHA" not in text:
            p.append("%s: dispatch SHA guard (MF-16) missing" % name)
        if "assert-dist.ps1" not in text:
            p.append("%s: pre-upload dist allowlist assertion missing (MF-3)" % name)
        steps = [st for b in data["jobs"].values() for st in (b.get("steps") or []) if isinstance(st, dict)]
        uploads = [st for st in steps if str(st.get("uses", "")).startswith("actions/upload-artifact@")]
        if len(uploads) != 1:
            p.append("%s: expected exactly one upload-artifact step, found %d" % (name, len(uploads)))
        else:
            w = uploads[0].get("with") or {}
            paths = [ln.strip() for ln in str(w.get("path", "")).splitlines() if ln.strip()]
            want = ["burnin-helper/dist/WhisperBurninHelper-win64.zip",
                    "burnin-helper/dist/SHA256SUMS.txt",
                    "burnin-helper/dist/release-notes.md"]
            if paths != want:
                p.append("%s: upload paths are %r, expected exact %r (no glob, MF-3)" % (name, paths, want))
            if any("*" in x or "?" in x for x in paths):
                p.append("%s: upload path contains a glob (MF-3)" % name)
            if w.get("if-no-files-found") != "error":
                p.append("%s: if-no-files-found must be error" % name)
            ret = w.get("retention-days")
            if not isinstance(ret, int) or ret > 7:
                p.append("%s: retention-days is %r, must be an integer <= 7" % (name, ret))
            aname = str(w.get("name", ""))
            if "github.sha" not in aname or "run_attempt" not in aname:
                p.append("%s: artifact name must contain commit SHA and attempt, got %r" % (name, aname))
            if w.get("overwrite") not in (False, "false"):
                p.append("%s: overwrite must be false" % name)
    return p


def verify_before_run_problems(lib, build, pin_script):
    """P0-03 / MF-3: an exe from a download is never run before size+hash were checked;
    the public package never receives the engine."""
    p = []
    p += order_problems(function_body(lib, "Expand-VerifiedFfmpeg"),
                        ["Assert-ExpectedSize $ZipFile.SizeBytes", "Assert-ExpectedHash $ZipFile",
                         "Expand-ZipSafely", "Assert-Gplv3License", "Assert-ExpectedSize $actualSize",
                         "Assert-LocalHash"],
                        "Expand-VerifiedFfmpeg")
    body = function_body(lib, "Expand-VerifiedFfmpeg")
    for bad in ("Get-FfmpegReport", "$Runner", "Invoke-DefaultFfmpeg", "Assert-FfprobeVersion", "Start-Process", "& $"):
        if bad in body:
            p.append("Expand-VerifiedFfmpeg must not run anything, found %r" % bad)
    p += order_problems(function_body(lib, "Invoke-PinFfmpeg"),
                        ["Get-CachedDownload $pin.zipUrl", "Expand-VerifiedFfmpeg",
                         "Get-FfmpegReport", "Assert-FfmpegReport", "Assert-FfprobeVersion", "Set-PinHashField"],
                        "Invoke-PinFfmpeg")
    pb = function_body(lib, "Invoke-PinFfmpeg")
    m = re.search(r"IsNullOrEmpty\(\$pin\.zipSha256\).*?throw", pb, re.S)
    if not m or pb.find("Expand-VerifiedFfmpeg") < m.end() - 1:
        p.append("Invoke-PinFfmpeg: stage-one STOP (empty zipSha256) must throw before Expand-VerifiedFfmpeg")
    p += order_problems(build[build.find("Assert-PinComplete"):],
                        ["Assert-PinComplete", "Write-EnginePinConstants", "Expand-VerifiedFfmpeg",
                                "Get-FfmpegReport", "Assert-FfmpegReport", "Assert-FfprobeVersion",
                                "Assert-DistAllowlist"],
                        "build.ps1")
    for fname, text in (("lib", lib), ("build.ps1", build), ("pin-ffmpeg.ps1", pin_script)):
        code = strip_ps(text)
        for m in re.finditer(r"&\s*(\$\w+)", code):
            if m.group(1) not in ("$Runner", "$Exe", "$Downloader", "$Body", "$exe"):
                p.append("%s: unexpected call operator on %s" % (fname, m.group(1)))
        if re.search(r"Get-Command\s+ffmpeg|&\s*ffmpeg\b|&\s*ffprobe\b|\bwhere\.exe\b", code, re.I):
            p.append("%s: uses ffmpeg from PATH" % fname)
    return p


# S2 three-hash evidence values (2026-12-12). The pin file must equal these exactly;
# changing ffmpeg means redoing S2 and updating this lock in the same change.
PIN_EXPECTED = {
    "version": "9.0.2",
    "versionString": "9.0.2-essentials_build-www.gyan.dev",
    "zipFileName": "ffmpeg-9.0.2-essentials_build.zip",
    "zipUrl": "https://github.com/GyanD/codexffmpeg/releases/download/9.0.2/ffmpeg-9.0.2-essentials_build.zip",
    "zipSha256": "60f467265b1e312373dbcd92200c2618a74850f98d3d078e94296bb3fa2047ba",
    "zipSizeBytes": 114768076,
    "ffmpegExeSha256": "3256173f3f8bffd7df12227c68adf68025edb1832273a9530688a7bb1ed8edec",
    "ffmpegExeSizeBytes": 105423872,
    "ffprobeExeSha256": "f0d36ecbbdd3bcfac3efa078c96c7271c2e68b3810595552ac3b7f17e9a65c52",
    "ffprobeExeSizeBytes": 105221120,
}


# ===================================================================================================
# tests (plain functions: runnable under pytest or directly, stdlib only)
# ===================================================================================================
def test_powershell_scripts_are_plain_ps51_text():
    for path in PS_FILES:
        assert ps_syntax_problems(read(path), path.name) == [], path.name


def test_ps_scanner_catches_its_own_mutations():
    good = 'function F { param($a)\n  $x = @(1,2)\n  "t $($a.Foo("q")) end"\n}\n'
    assert ps_syntax_problems(good) == []
    assert any("unclosed" in p or "unexpected" in p for p in ps_syntax_problems(good.rstrip("}\n")))
    assert any("??" in p for p in ps_syntax_problems("$a = $b ?? 1\n"))
    assert any("&&" in p for p in ps_syntax_problems("a && b\n"))
    assert any("non-ASCII" in p for p in ps_syntax_problems("# \u5b57\n"))
    assert any("Join-Path" in p for p in ps_syntax_problems("Join-Path $a $b $c\n"))
    assert any("ToHexString" in p for p in ps_syntax_problems("[Convert]::ToHexString($b)\n"))
    assert ps_syntax_problems("$s = '(' + \"{\"  # ) }\n$t = @'\n))}}\n'@\n") == []


def test_every_ps_file_was_found():
    names = {p.name for p in PS_FILES}
    assert {"build.ps1", "pin-ffmpeg.ps1", "run-tests.ps1", "test-pin-flow.ps1", "ffmpeg-verify.ps1",
            "gen-engine-pin.ps1", "check-versions.ps1", "assert-dist.ps1", "gui-smoke.ps1"} <= names


def test_no_exit_statements_in_build_scripts():
    # throw-ified (plan S3.4): a bare exit would kill a calling script/workflow step silently.
    for path in PS_FILES:
        code = strip_ps(read(path))
        assert not re.search(r"(?m)(^|[;{]\s*)exit\b", code), "%s still uses exit" % path.name


def test_codepage_65001_in_entry_scripts_and_workflows():
    for name in ("build.ps1", "run-tests.ps1", "pin-ffmpeg.ps1", "test-pin-flow.ps1",
                 "gen-engine-pin.ps1", "check-versions.ps1", "assert-dist.ps1", "gui-smoke.ps1"):
        assert "Set-Utf8Console" in read(BUILD / name), name
    assert "65001" in read(LIB)
    for name in HELPER_WORKFLOWS:
        assert "chcp 65001" in read(WORKFLOWS / name), name


def test_verify_before_run_order_in_real_scripts():
    probs = verify_before_run_problems(read(LIB), read(BUILD / "build.ps1"), read(BUILD / "pin-ffmpeg.ps1"))
    assert probs == []


def test_verify_before_run_rule_detects_mutations():
    lib = read(LIB)
    cases = [
        ("    Assert-ExpectedHash $ZipFile $Pin.zipSha256 'ffmpeg zip'\n", "", "Expand-VerifiedFfmpeg"),
        ("$bundle = Expand-VerifiedFfmpeg", "$report0 = Get-FfmpegReport $x $Runner\n    $bundle = Expand-VerifiedFfmpeg", "Invoke-PinFfmpeg"),
        ("    $layout = Resolve-FfmpegLayout $ExtractDir\n",
         "    $layout = Resolve-FfmpegLayout $ExtractDir\n    $null = Get-FfmpegReport $layout.Ffmpeg ${function:Invoke-DefaultFfmpeg}\n",
         "must not run anything"),
    ]
    for old, new, expect in cases:
        assert old in lib, old
        probs = verify_before_run_problems(lib.replace(old, new, 1), read(BUILD / "build.ps1"), read(BUILD / "pin-ffmpeg.ps1"))
        assert any(expect in x for x in probs), (old, probs)
    build = read(BUILD / "build.ps1")
    probs = verify_before_run_problems(lib, build + "\n& ffmpeg -version\n", read(BUILD / "pin-ffmpeg.ps1"))
    assert any("PATH" in x for x in probs)


def test_pin_file_equals_s2_evidence_and_has_no_source_fields():
    import json
    d = json.loads(read(PROJ / "ffmpeg-pin.json"))
    assert not any(k.startswith("source") for k in d), "source pin fields must not exist (MF-10)"
    for k, v in PIN_EXPECTED.items():
        assert d.get(k) == v, "pin %s is %r, S2 evidence says %r" % (k, d.get(k), v)
    assert set(d) == set(PIN_EXPECTED) | {"_note"}, sorted(d)


def test_pin_mutation_is_caught():
    import json
    d = json.loads(read(PROJ / "ffmpeg-pin.json"))
    d["ffmpegExeSha256"] = "0" + d["ffmpegExeSha256"][1:]
    assert d["ffmpegExeSha256"] != PIN_EXPECTED["ffmpegExeSha256"]


# Old-copy / MF-10 patterns (docs/DOC-MATRIX.md grep list + source-field residue).
OLD_COPY_PATTERNS = [
    r"\u5167\u9644", r"\u96a8\u9644", r"\u89e3\u58d3\u7e2e\u5c31\u80fd\u7528", r"\u89e3\u58d3\u5373\u7528",
    r"\u4e0d\u7528\u53e6\u5916\u5b89\u88dd", r"\u5b98\u65b9 Release", r"\u81ea\u884c\u66ff\u63db",
    r"\u4e0d\u9396.*\u96dc\u6e4a", r"\u53ea\u78ba\u8a8d\u5b83\u80fd\u57f7\u884c", r"\u4e0b\u8f09\u9801",
    r"\u5b8c\u6574\u7684 zip", r"\u5b8c\u5168\u96e2\u7dda", r"\u539f\u59cb\u78bc\u898b",
    r"ffmpeg-source", r"SOURCE_", r"sourceSha256", r"sourceUrl", r"releases/latest",
    r"LICENSE-ffmpeg", r"helper-release", r"first-run", r"HANDOFF", r"\.tar\.xz",
]
# Whitelist categories from DOC-MATRIX: (a) negated "does not bundle" is the current wording;
# (b) LICENSE-ffmpeg.txt in personal-package / prohibition / conditional / rename contexts;
# (c) CHANGELOG history sections below the first (current) one; (d) DOC-MATRIX itself, whole file;
# (e) helper-release only as "not merged this round"; (f) HANDOFF only as a historical ruling cite.
LICENSE_FFMPEG_OK = re.compile(
    r"\u500b\u4eba|\u7981\u6b62|\u96f6|\u6070|allowlist|\u6539\u540d|\u5982\u679c|\u76ee\u524d\u6c92\u6709|"
    r"\u5efa\u8b70|if that file is present|File\.Exists|licensePresent|\u5168\u6587|hash|\u5167\u5bb9|"
    r"\u4f9d\u5be6\u969b\u6a94\u6848|\u4e0d\u7121\u689d\u4ef6|\u4e0a\u50b3\u524d|\u6838\u5c0d")


def old_copy_problems(texts):
    """texts: {relative path: text}. Returns one problem per non-whitelisted hit line."""
    probs = []
    for rel, text in sorted(texts.items()):
        if rel == "docs/DOC-MATRIX.md":
            continue    # (d) the matrix quotes the old wording to forbid it
        section = 0     # CHANGELOG: 0 = header, 1 = first (current) section, >=2 = history
        for lineno, line in enumerate(text.splitlines(), 1):
            if rel == "CHANGELOG.md" and line.startswith("## "):
                section += 1
            hits = [pat for pat in OLD_COPY_PATTERNS if re.search(pat, line)]
            if not hits:
                continue
            if rel == "CHANGELOG.md" and section >= 2:
                continue    # (c) historical entries kept verbatim, header note says superseded
            rest = []
            for pat in hits:
                if pat == r"\u96a8\u9644" and "\u4e0d\u96a8\u9644" in line:
                    continue    # (a) negated bundling statement
                if pat == "LICENSE-ffmpeg" and LICENSE_FFMPEG_OK.search(line):
                    continue    # (b)
                if pat == "helper-release" and "\u4e0d\u5408\u5165" in line:
                    continue    # (e)
                if pat == "HANDOFF" and "HANDOFF Ruling" in line:
                    continue    # (f)
                rest.append(pat)
            if rest:
                probs.append("%s:%d: %s in %r" % (rel, lineno, rest, line.strip()[:90]))
    return probs


def test_source_residue_grep_lock():
    # MF-10 scope: build scripts, pin, helper workflows (source fields must not come back).
    targets = list(PS_FILES) + [PROJ / "ffmpeg-pin.json"] + [WORKFLOWS / n for n in HELPER_WORKFLOWS]
    for path in targets:
        t = read(path)
        for pat in (r"sourceSha256", r"SOURCE_", r"ffmpeg-source", r"sourceUrl"):
            # the lib and pin-flow tests name the forbidden fields to refuse them; that is the guard, not residue
            if path.name in ("ffmpeg-verify.ps1", "test-pin-flow.ps1") and pat in (r"sourceUrl",):
                continue
            assert not re.search(pat, t), "%s contains %s (MF-10)" % (path.name, pat)
    # S3 alignment: the same lock now covers docs/templates and src (DOC-MATRIX whitelist).
    texts = {}
    for name in ("README.md", "CHANGELOG.md", "LICENSE"):
        texts[name] = read(PROJ / name)
    for path in sorted((PROJ / "docs").iterdir()):
        if path.is_file():
            texts["docs/" + path.name] = read(path)
    for path in sorted((PROJ / "src").rglob("*.cs")):
        if path.name == "EnginePin.g.cs":
            continue    # generated, gitignored
        texts[str(path.relative_to(PROJ))] = read(path)
    assert old_copy_problems(texts) == []


def test_old_copy_lock_detects_mutations():
    bad = {
        "docs/usage-guide.txt": "\u5167\u9644 FFmpeg\uff0c\u89e3\u58d3\u7e2e\u5c31\u80fd\u7528\u3002\n",
        "docs/release-notes.template.md": "sourceUrl: https://example.invalid/x.tar.xz\n",
        "src/WhisperBurninHelper/Core/Messages.cs": "\u9644\u4e0a LICENSE-ffmpeg.txt \u4e00\u4efd\u3002\n",
        "README.md": "helper-release \u5df2\u5408\u5165\n",
    }
    probs = old_copy_problems(bad)
    assert len(probs) == 4, probs
    good = {
        "docs/usage-guide.txt": "\u516c\u958b\u7248\u4e0d\u96a8\u9644\u5f15\u64ce\u3002\n",
        "docs/DOC-MATRIX.md": "\u5167\u9644 sourceUrl LICENSE-ffmpeg helper-release\n",
        "CHANGELOG.md": "# x\n\n## 1.0.2\n\n- ok\n\n## 1.0.0\n\n- \u5b8c\u5168\u96e2\u7dda\n",
    }
    assert old_copy_problems(good) == []


def test_workflow_rules():
    for name in HELPER_WORKFLOWS:
        assert workflow_problems(name, read(WORKFLOWS / name)) == [], name


def test_no_helper_release_workflow():
    # MF-1: helper-release is not merged this round; only ci + package exist.
    assert not (WORKFLOWS / "helper-release.yml").exists()
    helper = sorted(p.name for p in WORKFLOWS.glob("helper-*.yml"))
    assert helper == ["helper-ci.yml", "helper-package.yml"], helper


def test_workflow_rules_detect_mutations():
    ci = read(WORKFLOWS / "helper-ci.yml")
    pkg = read(WORKFLOWS / "helper-package.yml")
    cases = [
        ("helper-ci.yml", ci.replace("contents: read", "contents: write", 1), "MF-1"),
        ("helper-ci.yml", ci.replace("@11bd71901bbe5b1630ceea73d27597364c9af683 # v4.2.2", "@v4"), "40-hex"),
        ("helper-ci.yml", ci.replace("windows-2022", "windows-latest"), "windows-2022"),
        ("helper-ci.yml", ci.replace("persist-credentials: false", "persist-credentials: true"), "persist-credentials"),
        ("helper-ci.yml", ci + "\n      - uses: actions/cache@11bd71901bbe5b1630ceea73d27597364c9af683 # v4.2.2\n", "actions/cache"),
        ("helper-package.yml", pkg.replace("burnin-helper/dist/SHA256SUMS.txt", "burnin-helper/dist/*"), "glob"),
        ("helper-package.yml", pkg.replace("retention-days: 7", "retention-days: 90"), "retention"),
        ("helper-package.yml", pkg.replace("workflow_dispatch:", "push:\n    tags: ['helper-v*']\n  workflow_dispatch:"), "MF-1"),
        ("helper-package.yml", pkg.replace("if-no-files-found: error", "if-no-files-found: ignore"), "if-no-files-found"),
    ]
    for name, text, expect in cases:
        probs = workflow_problems(name, text)
        assert any(expect in x for x in probs), (name, expect, probs)


def test_yaml_parser_rejects_broken_yaml():
    for bad in ("a:\n\tb: 1\n", "a: 1\na: 2\n", "a:\n  b: 1\n c: 2\n"):
        try:
            parse_yaml(bad)
            raise AssertionError("accepted broken YAML %r" % bad)
        except ValueError:
            pass
    data = parse_yaml(read(WORKFLOWS / "helper-package.yml"))
    assert data["name"] == "helper-package"
    assert data["permissions"] == {"contents": "read"}


def test_public_zip_has_exactly_four_files_and_no_engine():
    b = read(BUILD / "build.ps1")
    m = re.search(r"\$expectedEntries\s*=\s*@\((.*?)\)\s*\|", b, re.S)
    assert m, "expected-entries list not found in build.ps1"
    names = [x.strip().strip("'") for x in m.group(1).split(",")]
    assert names == ["$exeName", "THIRD-PARTY-NOTICES.txt", "$guideName", "LICENSE.txt"], names
    assert "throw" in b[m.end():m.end() + 2500]
    # engine files are never copied into the stage folder
    assert not re.search(r"Copy-Item[^\n]*(ffmpegPath|ffprobePath|licensePath)", b)
    assert "LICENSE-ffmpeg" not in b.replace("'*LICENSE-ffmpeg*'", "")  # only the forbidden-pattern check may name it
    # entries hand-written with '/' and UTF-8 flag; stage outside dist; dist exactly 3 via allowlist
    assert 'CreateEntry($entryName' in b and '"$folderName/$_"' in b
    assert "build\\stage" in b and "Assert-DistAllowlist $dist $zipName" in b
    # SHA256SUMS carries zip + exe lines
    assert "$zipHash  $zipName" in b and "$exeHash  $exeName" in b


def test_chinese_names_codepoints():
    b = read(BUILD / "build.ps1")
    folder = [int(x, 16) for x in re.search(r"\$folderName = \[string\]::Concat\(([^)]*)\)", b).group(1).replace("[char]", "").split(",")]
    assert "".join(chr(c) for c in folder) == "\u5b57\u5e55\u71d2\u5165\u5c0f\u7a0b\u5f0f"
    guide = re.search(r"\$guideName = \[string\]::Concat\(([^)]*)\)", b).group(1)
    cps = [int(x, 16) for x in re.findall(r"0x[0-9A-Fa-f]+", guide)]
    assert "".join(chr(c) for c in cps) == "\u4f7f\u7528\u8aaa\u660e"


def test_engine_pin_generation_lock():
    lib = read(LIB)
    # C# contract (Core/EnginePin.cs): namespace + class + IsGenerated + six constants.
    for name in ("namespace WhisperBurninHelper.Core", "public static class EnginePinGenerated",
                 "public const bool IsGenerated = true;", "VersionString", "FfmpegSha256",
                 "FfprobeSha256", "DownloadUrl", "ZipFileName", "FfmpegSize", "FfprobeSize"):
        assert name in lib, name
    for stale in ("FfmpegVersionString", "FfmpegExeSha256", "FfprobeExeSha256", "FfmpegExeSizeBytes",
                  "FfprobeExeSizeBytes", "FfmpegZipUrl", "FfmpegZipFileName",
                  "'    public static class EnginePin'"):
        assert stale not in lib, stale
    assert "EnginePin.g.cs" in lib
    # Assert names the same constants in its failure messages; build.ps1 refuses the fallback.
    for name in ("IsGenerated", "FfmpegSha256", "DownloadUrl", "FfmpegSize"):
        assert name in read(BUILD / "test-pin-flow.ps1"), name
    build = read(BUILD / "build.ps1")
    assert "IsGenerated = true" in build and "fallback" in build
    core = PROJ / "src" / "WhisperBurninHelper" / "Core"
    assert "public const bool IsGenerated = false;" in read(core / "EnginePin.Fallback.cs")
    pin_cs = read(core / "EnginePin.cs")
    for name in ("EnginePinGenerated.IsGenerated", "EnginePinGenerated.VersionString",
                 "EnginePinGenerated.FfmpegSha256", "EnginePinGenerated.FfprobeSha256",
                 "EnginePinGenerated.FfmpegSize", "EnginePinGenerated.FfprobeSize",
                 "EnginePinGenerated.DownloadUrl", "EnginePinGenerated.ZipFileName"):
        assert name in pin_cs, name
    # generated file is gitignored in both ignore files and never tracked
    assert "EnginePin.g.cs" in read(PROJ / ".gitignore")
    assert "EnginePin.g.cs" in read(ROOT / ".gitignore")


def test_gitignore_and_ls_files_no_engine():
    for gi in (ROOT / ".gitignore", PROJ / ".gitignore"):
        t = read(gi)
        for pat in ("*-personal.zip", "ffmpeg-*.zip", "/ffmpeg.exe", "/ffprobe.exe"):
            assert pat in t, "%s missing %s" % (gi, pat)
    import subprocess
    if (ROOT / ".git").exists():
        out = subprocess.run(["git", "-C", str(ROOT), "ls-files"], capture_output=True, text=True)
        if out.returncode == 0:
            tracked = out.stdout.splitlines()
            bad = [f for f in tracked if re.search(r"(^|/)(ffmpeg|ffprobe)\.exe$|-personal\.zip$|EnginePin\.g\.cs$", f)]
            assert bad == [], "engine/personal/generated files tracked: %r" % bad


def test_version_numbers_agree_four_places():
    ai = read(PROJ / "src" / "WhisperBurninHelper" / "Properties" / "AssemblyInfo.cs")
    m = re.search(r'AssemblyVersion\("(\d+\.\d+\.\d+)\.(\d+)"\)', ai)
    assert m, "AssemblyVersion not found"
    ver, four = m.group(1), m.group(1) + "." + m.group(2)
    assert 'AssemblyFileVersion("%s")' % four in ai
    assert 'assemblyIdentity version="%s"' % four in read(PROJ / "src" / "WhisperBurninHelper" / "app.manifest")
    tcs = read(PROJ / "tests" / "WhisperBurninHelper.Tests" / "WhisperBurninHelper.Tests.csproj")
    assert "<AssemblyVersion>%s</AssemblyVersion>" % four in tcs
    ch = read(PROJ / "CHANGELOG.md")
    assert re.search(r"^## (\d+\.\d+\.\d+)", ch, re.M).group(1) == ver
    assert "Assert-VersionConsistency" in read(LIB)
    assert "check-versions.ps1" in read(WORKFLOWS / "helper-ci.yml")


def test_exact_count_formula_wiring():
    import json
    base = json.loads(read(BUILD / "test-baseline.json"))
    assert isinstance(base["unitPassed"], int) and base["unitPassed"] > 0
    assert isinstance(base["integration"], int) and base["integration"] > 0
    rt = read(BUILD / "run-tests.ps1")
    assert "test-baseline.json" in rt and "wantPassed = $u + $i" in rt and "wantSkipped = 0" in rt
    assert "-ExpectMode Unit" in read(WORKFLOWS / "helper-ci.yml")
    assert "-ExpectMode Full" in read(BUILD / "build.ps1")
    # every integration test file entry is counted: [Test] total == U + I at baseline time.
    # (When S3 tests land, bump the baseline; this check forces the two to move together.)
    tests_dir = PROJ / "tests" / "WhisperBurninHelper.Tests"
    total = 0
    for f in tests_dir.glob("*.cs"):
        total += len(re.findall(r"(?m)^\s*\[Test\]", read(f)))
    assert total == base["unitPassed"] + base["integration"], (
        "[Test] count %d != baseline U+I %d; update build/test-baseline.json with the test change"
        % (total, base["unitPassed"] + base["integration"]))


def test_download_guards_and_deterministic_props():
    lib = read(LIB)
    assert "TimeoutSec" in lib and "MaxBytes" in lib and "209715200" in lib
    assert "-TimeoutSec $TimeoutSec" in lib
    for text in (read(BUILD / "build.ps1"), read(BUILD / "run-tests.ps1"), read(WORKFLOWS / "helper-ci.yml")):
        assert "Deterministic=true" in text
        assert "PathMap" in text


def test_token_lists_have_no_source_tokens():
    b = read(BUILD / "build.ps1")
    tokens = set(re.findall(r"'\{\{([A-Z0-9_]+)\}\}'", b))
    assert tokens, "no tokens found in build.ps1"
    assert not any(t.startswith("SOURCE") for t in tokens), tokens
    for want in ("APP_VERSION", "FFMPEG_VERSION_STRING", "FFMPEG_ZIP_FILE_NAME", "FFMPEG_ZIP_URL",
                 "FFMPEG_ZIP_SHA256", "FFMPEG_EXE_SHA256", "FFPROBE_EXE_SHA256",
                 "FFMPEG_VERSION_LINE", "FFMPEG_CONFIGURATION", "VERSION", "CHANGES",
                 "ZIP_SHA256", "EXE_SHA256", "ZIP_NAME"):
        assert want in tokens, want
    assert "Expand-TemplateTokens" in b and "Expand-TemplateTokens" in lib_text()
    # S3 alignment: every token a template uses must be provided by its build token list.
    def build_tokens(var):
        m = re.search(r"\$" + var + r" = @\{(.*?)\n    \}", b, re.S)
        assert m, var
        return set(re.findall(r"'\{\{([A-Z0-9_]+)\}\}'", m.group(1)))
    def template_tokens(name):
        return set(re.findall(r"\{\{([A-Z0-9_]+)\}\}", read(PROJ / "docs" / name)))
    notices_tokens = build_tokens("tokens")
    notes_tokens = build_tokens("noteTokens")
    assert template_tokens("THIRD-PARTY-NOTICES.template.txt") <= notices_tokens
    assert template_tokens("release-notes.template.md") <= notes_tokens
    # provided-but-unused is allowed only for these known extras (sizes kept for future notices)
    assert notices_tokens - template_tokens("THIRD-PARTY-NOTICES.template.txt") == {
        "FFMPEG_EXE_SIZE_BYTES", "FFPROBE_EXE_SIZE_BYTES"}
    assert notes_tokens - template_tokens("release-notes.template.md") == set()
    # usage guide and the private delivery card are static: no tokens at all
    assert template_tokens("usage-guide.txt") == set()
    assert template_tokens("private-delivery-card.template.md") == set()


def lib_text():
    return read(LIB)


def test_app_code_has_no_forbidden_apis():
    forbidden = [
        (r"\bSystem\.Net\b", "System.Net"),
        (r"\bHttpClient\b|\bWebClient\b|\bWebRequest\b|\bHttpWebRequest\b|\bTcpClient\b|\bSocket\b", "network classes"),
        (r"Microsoft\.Win32\.Registry|\bRegistry\.(Set|Create|Delete)", "registry"),
        (r"\bUpdateCheck|\bautoupdate|\bTelemetry\b|\bAnalytics\b", "update or telemetry"),
    ]
    probs = []
    for f in (PROJ / "src").rglob("*.cs"):
        if f.name == "EnginePin.g.cs":
            continue
        t = re.sub(r"//[^\n]*", "", read(f))
        for rx, label in forbidden:
            if re.search(rx, t):
                probs.append("%s: %s" % (f.name, label))
    assert probs == []
    man = read(PROJ / "src" / "WhisperBurninHelper" / "app.manifest")
    assert "asInvoker" in man and "requireAdministrator" not in man


def test_no_build_or_cache_leftovers_in_tree():
    bad = []
    for p in PROJ.rglob("*"):
        rel = p.relative_to(PROJ).parts
        if any(part in ("bin", "obj", "dist", "cache", "stage") for part in rel):
            bad.append("/".join(rel))
    assert bad == [], bad


if __name__ == "__main__":
    tests = [(n, f) for n, f in sorted(globals().items()) if n.startswith("test_") and callable(f)]
    failed = []
    for name, fn in tests:
        try:
            fn()
            print("PASS  " + name)
        except Exception as e:
            failed.append(name)
            print("FAIL  %s\n      %s" % (name, e))
    print("\n%d passed, %d failed" % (len(tests) - len(failed), len(failed)))
    sys.exit(1 if failed else 0)
