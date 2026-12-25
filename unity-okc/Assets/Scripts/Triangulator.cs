using System.Collections.Generic;
using UnityEngine;

namespace AcrossTheAisle
{
    // Ear-clipping triangulation for simple polygons. Input in any winding; output indices refer to the input array,
    // triangles are counter-clockwise when the polygon is viewed in the (x, y) plane with y up.
    public static class Triangulator
    {
        public static float SignedArea(IList<Vector2> p)
        {
            float a = 0f;
            for (int i = 0, j = p.Count - 1; i < p.Count; j = i++)
                a += p[j].x * p[i].y - p[i].x * p[j].y;
            return a * 0.5f;
        }

        static float Cross(Vector2 a, Vector2 b) { return a.x * b.y - a.y * b.x; }

        static bool InTri(Vector2 p, Vector2 a, Vector2 b, Vector2 c)
        {
            float d1 = Cross(b - a, p - a);
            float d2 = Cross(c - b, p - b);
            float d3 = Cross(a - c, p - c);
            bool neg = (d1 < 0f) || (d2 < 0f) || (d3 < 0f);
            bool pos = (d1 > 0f) || (d2 > 0f) || (d3 > 0f);
            return !(neg && pos);
        }

        public static List<int> Triangulate(Vector2[] p)
        {
            List<int> res = new List<int>();
            int n = p.Length;
            if (n < 3) return res;
            List<int> idx = new List<int>(n);
            if (SignedArea(p) > 0f) { for (int i = 0; i < n; i++) idx.Add(i); }
            else { for (int i = n - 1; i >= 0; i--) idx.Add(i); }

            int guard = 0;
            while (idx.Count > 3 && guard++ < 20000)
            {
                bool clipped = false;
                int cnt = idx.Count;
                for (int i = 0; i < cnt; i++)
                {
                    int i0 = idx[(i + cnt - 1) % cnt];
                    int i1 = idx[i];
                    int i2 = idx[(i + 1) % cnt];
                    Vector2 a = p[i0], b = p[i1], c = p[i2];
                    if (Cross(b - a, c - b) <= 1e-5f) continue;
                    bool inside = false;
                    for (int k = 0; k < cnt; k++)
                    {
                        int v = idx[k];
                        if (v == i0 || v == i1 || v == i2) continue;
                        if (InTri(p[v], a, b, c)) { inside = true; break; }
                    }
                    if (inside) continue;
                    res.Add(i0); res.Add(i1); res.Add(i2);
                    idx.RemoveAt(i);
                    clipped = true;
                    break;
                }
                if (!clipped)
                {
                    for (int i = 1; i < idx.Count - 1; i++) { res.Add(idx[0]); res.Add(idx[i]); res.Add(idx[i + 1]); }
                    return res;
                }
            }
            if (idx.Count == 3) { res.Add(idx[0]); res.Add(idx[1]); res.Add(idx[2]); }
            return res;
        }
    }
}
