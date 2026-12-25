using UnityEngine;

namespace AcrossTheAisle
{
    public class PhotoSet { public Texture2D albedo, normal, rough; }

    // Picks up free CC0 photoscanned texture sets dropped into Assets/Resources/Photoreal/<asphalt|sidewalk|grass>/.
    public static class Photoreal
    {
        public static PhotoSet Load(string sub)
        {
            Texture2D[] all = Resources.LoadAll<Texture2D>("Photoreal/" + sub);
            if (all == null || all.Length == 0) return null;
            PhotoSet s = new PhotoSet();
            foreach (Texture2D t in all)
            {
                string n = t.name.ToLowerInvariant();
                if (n.Contains("dx")) continue;
                if (n.Contains("nor")) { if (s.normal == null) s.normal = t; }
                else if (n.Contains("rough") || n.Contains("rgh")) { if (s.rough == null) s.rough = t; }
                else if (n.Contains("diff") || n.Contains("albedo") || n.Contains("color") || n.Contains("col") || n.Contains("base"))
                { if (s.albedo == null) s.albedo = t; }
            }
            return s.albedo != null ? s : null;
        }

        // URP wants smoothness in the albedo alpha here: smoothness = 1 - roughness
        public static Texture2D WithSmoothness(PhotoSet p)
        {
            Texture2D a = p.albedo, r = p.rough;
            if (r == null || !a.isReadable || !r.isReadable || a.width != r.width || a.height != r.height) return a;
            try
            {
                Color32[] ca = a.GetPixels32(), cr = r.GetPixels32();
                for (int i = 0; i < ca.Length; i++) ca[i].a = (byte)(255 - cr[i].r);
                Texture2D t = new Texture2D(a.width, a.height, TextureFormat.RGBA32, true, false);
                t.SetPixels32(ca); t.wrapMode = TextureWrapMode.Repeat; t.anisoLevel = 8; t.Apply(true, false);
                return t;
            }
            catch { return a; }
        }
    }
}
