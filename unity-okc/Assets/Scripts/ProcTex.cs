using UnityEngine;

namespace AcrossTheAisle
{
    // Procedural PBR surfaces: albedo (alpha = smoothness) + tangent-space normal map. All tileable.
    public static class ProcTex
    {
        static float Hash(int x, int y, int s)
        {
            unchecked
            {
                int h = x * 374761393 + y * 668265263 + s * 1442695041;
                h = (h ^ (h >> 13)) * 1274126177;
                h ^= h >> 16;
                return (h & 0xffffff) / 16777215f;
            }
        }

        static int Mod(int a, int m) { int r = a % m; return r < 0 ? r + m : r; }

        static float VNoise(float x, float y, int s, int period)
        {
            int x0 = Mathf.FloorToInt(x), y0 = Mathf.FloorToInt(y);
            float fx = x - x0, fy = y - y0;
            fx = fx * fx * (3f - 2f * fx); fy = fy * fy * (3f - 2f * fy);
            int xa = Mod(x0, period), xb = Mod(x0 + 1, period), ya = Mod(y0, period), yb = Mod(y0 + 1, period);
            float a = Hash(xa, ya, s), b = Hash(xb, ya, s), c = Hash(xa, yb, s), d = Hash(xb, yb, s);
            return Mathf.Lerp(Mathf.Lerp(a, b, fx), Mathf.Lerp(c, d, fx), fy);
        }

        // u,v in 0..1 (wraps), returns 0..1
        static float Fbm(float u, float v, int baseFreq, int oct, int seed)
        {
            float amp = 0.5f, sum = 0f, norm = 0f; int f = baseFreq;
            for (int o = 0; o < oct; o++)
            {
                sum += amp * VNoise(u * f, v * f, seed + o * 17, f);
                norm += amp; amp *= 0.5f; f *= 2;
            }
            return sum / norm;
        }

        static byte B(float v) { return (byte)Mathf.Clamp(Mathf.RoundToInt(v * 255f), 0, 255); }

        static Texture2D Make(int s, Color32[] px, bool linear)
        {
            Texture2D t = new Texture2D(s, s, TextureFormat.RGBA32, true, linear);
            t.SetPixels32(px);
            t.wrapMode = TextureWrapMode.Repeat; t.filterMode = FilterMode.Trilinear; t.anisoLevel = 8;
            t.Apply(true, false);
            return t;
        }

        static Texture2D Normal(float[] h, int s, float k)
        {
            Color32[] px = new Color32[s * s];
            for (int y = 0; y < s; y++)
                for (int x = 0; x < s; x++)
                {
                    float l = h[y * s + (x - 1 + s) % s], r = h[y * s + (x + 1) % s];
                    float d = h[((y - 1 + s) % s) * s + x], u = h[((y + 1) % s) * s + x];
                    float nx = (l - r) * k, ny = (d - u) * k;
                    float inv = 1f / Mathf.Sqrt(nx * nx + ny * ny + 1f);
                    px[y * s + x] = new Color32(B(nx * inv * 0.5f + 0.5f), B(ny * inv * 0.5f + 0.5f), B(inv * 0.5f + 0.5f), 255);
                }
            return Make(s, px, true);
        }

        public static Texture2D Asphalt(out Texture2D normal)
        {
            const int S = 512;
            Color32[] px = new Color32[S * S]; float[] h = new float[S * S];
            for (int y = 0; y < S; y++)
                for (int x = 0; x < S; x++)
                {
                    float u = x / (float)S, v = y / (float)S;
                    float grain = Fbm(u, v, 64, 3, 1);
                    float mid = Fbm(u, v, 8, 3, 5);
                    float patch = Fbm(u, v, 3, 3, 9);
                    float speck = Hash(x, y, 4);
                    float val = 0.22f + (grain - 0.5f) * 0.14f + (mid - 0.5f) * 0.10f - (patch > 0.55f ? 0.05f : 0f);
                    if (speck > 0.965f) val += 0.18f;            // bright aggregate
                    else if (speck < 0.03f) val -= 0.08f;
                    float ridge = 1f - Mathf.Abs(2f * Fbm(u, v, 5, 4, 21) - 1f);   // thin crack network
                    float crack = Mathf.Clamp01((ridge - 0.965f) * 40f);
                    val *= 1f - 0.55f * crack;
                    float puddle = Mathf.SmoothStep(0f, 1f, (Fbm(u, v, 3, 3, 33) - 0.52f) * 6f);
                    float sm = 0.25f + puddle * 0.55f - crack * 0.1f;
                    px[y * S + x] = new Color32(B(val * 1.02f), B(val), B(val * 0.97f), B(sm));
                    h[y * S + x] = grain * 0.6f + mid * 0.2f + (speck > 0.965f ? 0.25f : 0f) - crack * 0.6f;
                }
            normal = Normal(h, S, 7f);
            return Make(S, px, false);
        }

        public static Texture2D Concrete(out Texture2D normal)
        {
            const int S = 512;
            Color32[] px = new Color32[S * S]; float[] h = new float[S * S];
            for (int y = 0; y < S; y++)
                for (int x = 0; x < S; x++)
                {
                    float u = x / (float)S, v = y / (float)S;
                    float mott = Fbm(u, v, 6, 4, 2), fine = Fbm(u, v, 96, 2, 8);
                    float val = 0.58f + (mott - 0.5f) * 0.16f + (fine - 0.5f) * 0.07f;
                    bool joint = (x % 256) < 3 || (y % 256) < 3;
                    float edge = ((x % 256) < 6 || (y % 256) < 6) ? 0.04f : 0f;
                    float hh = 0.55f + fine * 0.15f;
                    if (joint) { val *= 0.55f; hh = 0.15f; }
                    val += edge;
                    px[y * S + x] = new Color32(B(val), B(val * 0.99f), B(val * 0.95f), B(0.24f));
                    h[y * S + x] = hh;
                }
            normal = Normal(h, S, 5f);
            return Make(S, px, false);
        }

        public static Texture2D Grass(out Texture2D normal)
        {
            const int S = 512;
            Color32[] px = new Color32[S * S]; float[] h = new float[S * S];
            for (int y = 0; y < S; y++)
                for (int x = 0; x < S; x++)
                {
                    float u = x / (float)S, v = y / (float)S;
                    float big = Fbm(u, v, 6, 3, 3), blades = Fbm(u, v, 128, 2, 12);
                    float sp = Hash(x, y, 6);
                    float l = 0.55f + (big - 0.5f) * 0.5f + (blades - 0.5f) * 0.45f + (sp > 0.97f ? 0.15f : 0f);
                    float dry = Mathf.Clamp01((Fbm(u, v, 4, 3, 40) - 0.55f) * 3f);
                    float r = Mathf.Lerp(0.20f, 0.42f, dry) * l, g = Mathf.Lerp(0.34f, 0.38f, dry) * l, b = Mathf.Lerp(0.10f, 0.14f, dry) * l;
                    px[y * S + x] = new Color32(B(r), B(g), B(b), B(0.10f));
                    h[y * S + x] = blades * 0.7f + big * 0.3f;
                }
            normal = Normal(h, S, 6f);
            return Make(S, px, false);
        }

        // One tile = 4 windows wide (12.8 m) x 2 floors high (7 m). kind 0 = brick, 1 = concrete, 2 = glass curtain wall.
        public static Texture2D Facade(int kind, out Texture2D normal)
        {
            const int S = 512;
            Color32[] px = new Color32[S * S]; float[] h = new float[S * S];
            for (int y = 0; y < S; y++)
                for (int x = 0; x < S; x++)
                {
                    int cx = x & 127, cy = y & 255, cellx = x >> 7, celly = y >> 8;
                    float rnd = Hash(cellx, celly, 7);
                    float grain = Hash(x, y, 11);
                    float r, g, b, sm, hh;
                    if (kind == 0) Brick(x, y, cx, cy, rnd, grain, out r, out g, out b, out sm, out hh);
                    else if (kind == 1) Slab(x, y, cx, cy, rnd, grain, out r, out g, out b, out sm, out hh);
                    else Curtain(x, y, cx, cy, rnd, grain, out r, out g, out b, out sm, out hh);
                    px[y * S + x] = new Color32(B(r), B(g), B(b), B(sm));
                    h[y * S + x] = hh;
                }
            normal = Normal(h, S, 4f);
            return Make(S, px, false);
        }

        static void Glass(int cx, int cy, float rnd, int y0, int y1, out float r, out float g, out float b, out float sm, out float hh)
        {
            float t = (cy - y0) / (float)(y1 - y0);
            r = 0.17f + 0.10f * t; g = 0.22f + 0.12f * t; b = 0.30f + 0.15f * t;
            if (rnd < 0.22f) { r += 0.16f; g += 0.13f; b += 0.07f; }   // lit interior
            else if (rnd > 0.85f) { r *= 1.5f; g *= 1.5f; b *= 1.5f; } // brighter reflection
            sm = 0.93f; hh = 0.15f;
        }

        static void Brick(int x, int y, int cx, int cy, float rnd, float grain, out float r, out float g, out float b, out float sm, out float hh)
        {
            int row = y / 5, off = (row & 1) * 4;
            int bx = (x + off) % 9, by = y % 5;
            bool mortar = bx == 0 || by == 0;
            float bn = Hash((x + off) / 9, row, 3);
            float v = 0.66f + 0.18f * bn + (grain - 0.5f) * 0.06f;
            sm = 0.14f; hh = mortar ? 0.35f : 0.55f + 0.1f * bn;
            if (mortar) v = 0.9f;
            r = g = b = v;
            bool open = cx >= 26 && cx <= 102 && cy >= 66 && cy <= 190;
            bool frame = cx >= 22 && cx <= 106 && cy >= 62 && cy <= 194;
            bool sill = cx >= 20 && cx <= 108 && cy >= 56 && cy < 62;
            bool lintel = cx >= 20 && cx <= 108 && cy > 194 && cy <= 200;
            if (open)
            {
                bool mull = (cx >= 62 && cx <= 65) || (cy >= 126 && cy <= 129);
                if (mull) { r = g = b = 0.85f; sm = 0.3f; hh = 0.8f; }
                else Glass(cx, cy, rnd, 66, 190, out r, out g, out b, out sm, out hh);
            }
            else if (frame) { r = g = b = 0.85f; sm = 0.3f; hh = 0.8f; }
            else if (sill || lintel) { r = g = b = 0.78f; sm = 0.2f; hh = 0.95f; }
        }

        static void Slab(int x, int y, int cx, int cy, float rnd, float grain, out float r, out float g, out float b, out float sm, out float hh)
        {
            float v = 0.74f + (grain - 0.5f) * 0.05f;
            sm = 0.2f; hh = 0.6f;
            if (cy < 14) { v = 0.58f; hh = 0.8f; }                                  // floor slab edge
            else if (cy < 70) { v = 0.68f; hh = 0.5f; }                             // spandrel panel
            if ((x % 64) < 2) { v *= 0.6f; hh = 0.3f; }                              // panel seams
            r = g = b = v;
            bool open = cx >= 8 && cx <= 120 && cy >= 70 && cy <= 190;
            bool frame = cx >= 5 && cx <= 123 && cy >= 67 && cy <= 193;
            if (open)
            {
                bool mull = (cx >= 62 && cx <= 65) || (cy >= 128 && cy <= 130);
                if (mull) { r = g = b = 0.3f; sm = 0.5f; hh = 0.8f; }
                else Glass(cx, cy, rnd, 70, 190, out r, out g, out b, out sm, out hh);
            }
            else if (frame) { r = g = b = 0.35f; sm = 0.5f; hh = 0.75f; }
        }

        static void Curtain(int x, int y, int cx, int cy, float rnd, float grain, out float r, out float g, out float b, out float sm, out float hh)
        {
            bool vm = (x & 63) < 3, hm = cy < 4 || (cy >= 126 && cy < 130);
            if (cy < 38 && !vm) { float v = 0.30f + (grain - 0.5f) * 0.03f; r = g = b = v; sm = 0.45f; hh = 0.5f; return; }  // spandrel
            if (vm || hm) { r = g = b = 0.42f; sm = 0.6f; hh = 0.85f; return; }                                              // mullion
            float pane = Hash(x >> 6, y >> 7, 13);
            Glass(cx, cy, pane, 0, 255, out r, out g, out b, out sm, out hh);
            r *= 1.7f; g *= 1.7f; b *= 1.7f;
        }
    }
}
