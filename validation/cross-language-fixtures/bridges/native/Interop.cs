using System.Runtime.InteropServices;

namespace Fixture.Native
{
    public static class Interop
    {
        [DllImport("native", CallingConvention = CallingConvention.Cdecl)]
        public static extern int add_numbers(int a, int b);
    }
}
