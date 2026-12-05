using System;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
public static class LabMarshal {
    [DllImport("ole32.dll",PreserveSig=false)] static extern void CreateStreamOnHGlobal(IntPtr p,bool del,out IStream s);
    [DllImport("ole32.dll",PreserveSig=false)] static extern void CoMarshalInterface(IStream s,ref Guid id,IntPtr p,uint context,IntPtr dest,uint flags);
    [DllImport("ole32.dll",PreserveSig=false)] static extern void CoUnmarshalInterface(IStream s,ref Guid id,out IntPtr result);
    static Guid iid = new Guid("00020400-0000-0000-C000-000000000046");
    public static string Export(object doc) {
        IStream s; CreateStreamOnHGlobal(IntPtr.Zero,true,out s);
        IntPtr p=Marshal.GetIDispatchForObject(doc);
        try {
            CoMarshalInterface(s,ref iid,p,0,IntPtr.Zero,0);
            System.Runtime.InteropServices.ComTypes.STATSTG stat;
            s.Stat(out stat,1);
            byte[] bytes = new byte[(int)stat.cbSize];
            s.Seek(0,0,IntPtr.Zero); s.Read(bytes,bytes.Length,IntPtr.Zero);
            return Convert.ToBase64String(bytes);
        } finally { Marshal.Release(p); Marshal.ReleaseComObject(s); }
    }
    public static object Import(string data) {
        IStream s; CreateStreamOnHGlobal(IntPtr.Zero,true,out s);
        try {
            byte[] bytes=Convert.FromBase64String(data);
            s.Write(bytes,bytes.Length,IntPtr.Zero); s.Seek(0,0,IntPtr.Zero);
            IntPtr p; CoUnmarshalInterface(s,ref iid,out p);
            try {return Marshal.GetObjectForIUnknown(p);} finally { Marshal.Release(p); }
        } finally { Marshal.ReleaseComObject(s); }
    }
}
