using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;

namespace WhisperBurninHelper.Tests
{
    // 極簡測試框架：零 NuGet（與主程式同一原則）。測試方法加 [Test]，用 Assert 斷言。
    [AttributeUsage(AttributeTargets.Method)]
    public sealed class TestAttribute : Attribute { }

    public sealed class AssertionException : Exception
    {
        public AssertionException(string message) : base(message) { }
    }

    public sealed class SkipException : Exception
    {
        public SkipException(string reason) : base(reason) { }
    }

    public static class Assert
    {
        public static void True(bool condition, string message = null)
        {
            if (!condition) throw new AssertionException(message ?? "expected true");
        }

        public static void False(bool condition, string message = null)
        {
            if (condition) throw new AssertionException(message ?? "expected false");
        }

        public static void Equal<T>(T expected, T actual, string message = null)
        {
            if (!EqualityComparer<T>.Default.Equals(expected, actual))
            {
                throw new AssertionException((message != null ? message + ": " : "")
                    + "expected <" + Show(expected) + "> but was <" + Show(actual) + ">");
            }
        }

        public static void Near(double expected, double actual, double epsilon, string message = null)
        {
            if (double.IsNaN(actual) || Math.Abs(expected - actual) > epsilon)
            {
                throw new AssertionException((message != null ? message + ": " : "")
                    + "expected <" + expected + "> ±" + epsilon + " but was <" + actual + ">");
            }
        }

        public static void SequenceEqual<T>(IEnumerable<T> expected, IEnumerable<T> actual, string message = null)
        {
            string e = "[" + string.Join(" | ", expected.Select(x => Show(x))) + "]";
            string a = "[" + string.Join(" | ", actual.Select(x => Show(x))) + "]";
            if (e != a)
            {
                throw new AssertionException((message != null ? message + ": " : "")
                    + "expected " + e + " but was " + a);
            }
        }

        public static void Null(object value, string message = null)
        {
            if (value != null) throw new AssertionException(message ?? ("expected null but was <" + Show(value) + ">"));
        }

        public static void NotNull(object value, string message = null)
        {
            if (value == null) throw new AssertionException(message ?? "expected non-null");
        }

        public static void Contains(string haystack, string needle, string message = null)
        {
            if (haystack == null || haystack.IndexOf(needle, StringComparison.Ordinal) < 0)
            {
                throw new AssertionException((message != null ? message + ": " : "")
                    + "expected to contain <" + Show(needle) + "> in <" + Show(haystack) + ">");
            }
        }

        public static void DoesNotContain(string haystack, string needle, string message = null)
        {
            if (haystack != null && haystack.IndexOf(needle, StringComparison.Ordinal) >= 0)
            {
                throw new AssertionException((message != null ? message + ": " : "")
                    + "expected NOT to contain <" + Show(needle) + "> in <" + Show(haystack) + ">");
            }
        }

        public static void Throws<T>(Action action) where T : Exception
        {
            try
            {
                action();
            }
            catch (T)
            {
                return;
            }
            catch (Exception ex)
            {
                throw new AssertionException("expected " + typeof(T).Name + " but got " + ex.GetType().Name + ": " + ex.Message);
            }
            throw new AssertionException("expected " + typeof(T).Name + " but nothing was thrown");
        }

        private static string Show(object o)
        {
            if (o == null) return "null";
            return o.ToString().Replace("\r", "\\r").Replace("\n", "\\n");
        }
    }

    public static class Fixture
    {
        public static string Path(string name)
        {
            return System.IO.Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "fixtures", name);
        }

        public static string Read(string name)
        {
            return File.ReadAllText(Path(name), new System.Text.UTF8Encoding(false));
        }
    }

    public static class TestRunner
    {
        public static int Main(string[] args)
        {
            string filter = args.Length > 0 ? args[0] : null;
            var tests = new List<KeyValuePair<Type, MethodInfo>>();
            foreach (Type t in Assembly.GetExecutingAssembly().GetTypes())
            {
                foreach (MethodInfo m in t.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.Static))
                {
                    if (m.GetCustomAttribute<TestAttribute>() != null)
                    {
                        tests.Add(new KeyValuePair<Type, MethodInfo>(t, m));
                    }
                }
            }

            int passed = 0, failed = 0, skipped = 0;
            foreach (var test in tests.OrderBy(x => x.Key.Name).ThenBy(x => x.Value.Name))
            {
                string name = test.Key.Name + "." + test.Value.Name;
                if (filter != null && name.IndexOf(filter, StringComparison.OrdinalIgnoreCase) < 0) continue;
                try
                {
                    object instance = test.Value.IsStatic ? null : Activator.CreateInstance(test.Key);
                    test.Value.Invoke(instance, null);
                    passed++;
                    Console.WriteLine("PASS  " + name);
                }
                catch (TargetInvocationException ex)
                {
                    Exception inner = ex.InnerException ?? ex;
                    if (inner is SkipException)
                    {
                        skipped++;
                        Console.WriteLine("SKIP  " + name + "  (" + inner.Message + ")");
                    }
                    else
                    {
                        failed++;
                        Console.WriteLine("FAIL  " + name + "\n      " + inner.Message.Replace("\n", "\n      "));
                    }
                }
            }

            Console.WriteLine();
            Console.WriteLine("passed " + passed + ", failed " + failed + ", skipped " + skipped);
            if (passed + failed + skipped == 0)
            {
                Console.WriteLine("No test matched" + (filter != null ? " filter '" + filter + "'" : "") + ". Treated as failure.");
                return 1;
            }
            return failed == 0 ? 0 : 1;
        }
    }
}
