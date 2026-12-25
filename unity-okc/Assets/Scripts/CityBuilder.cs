using System;
using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace AcrossTheAisle
{
    // Builds Oklahoma City from the OpenStreetMap-derived data in Resources/okc_map.json at start-up.
    // Map x = east, map z = south, so Unity z = -map z (keeps north up).
    public class CityBuilder : MonoBehaviour
    {
        [Header("Materials (assigned by the setup menu)")]
        public Material asphaltMat, sidewalkMat, markWhiteMat, markYellowMat, grassMat, waterMat, roofMat, wallMat, trunkMat, leafMat, metalMat, railMat;
        public Transform car;
        public float cellSize = 300f;

        public bool Ready { get; private set; }
        public string Status = "Loading map...";
        public Vector3 SpawnPos;
        public float SpawnYaw;

        class MB
        {
            public List<Vector3> v = new List<Vector3>();
            public List<Vector3> n = new List<Vector3>();
            public List<Vector2> uv = new List<Vector2>();
            public List<int> t = new List<int>();
        }

        class Blocker { public float minx, minz, maxx, maxz; public Vector2[] poly; }

        readonly Dictionary<Vector3Int, MB> meshes = new Dictionary<Vector3Int, MB>();
        readonly Dictionary<Vector2Int, List<Blocker>> grid = new Dictionary<Vector2Int, List<Blocker>>();
        Material[] wallMats;
        Material[] leafMats;
        MapData map;
        System.Random rng = new System.Random(7);

        // material slots
        const int M_ASPH = 0, M_SIDE = 1, M_WHITE = 2, M_YELLOW = 3, M_GRASS = 4, M_WATER = 5, M_ROOF = 6, M_TRUNK = 8, M_METAL = 9, M_RAIL = 10, M_WALL0 = 20, M_LEAF0 = 40;

        static Vector2 P(float x, float z) { return new Vector2(x, -z); }

        void Start() { StartCoroutine(Build()); }

        IEnumerator Build()
        {
            Status = "Reading map data...";
            yield return null;
            map = MapLoader.Load();
            if (map == null) { Status = "Map data missing."; yield break; }

            MakeTextures();
            yield return null;

            Status = "Ground, parks, water...";
            BuildGround();
            yield return null;

            Status = "Roads...";
            BuildRoads();
            yield return null;

            Status = "Buildings...";
            int bi = 0;
            for (int i = 0; i < map.b.Length; i++)
            {
                BuildBuilding(map.b[i], i);
                if (++bi % 600 == 0) { Status = "Buildings " + i + "/" + map.b.Length; yield return null; }
            }
            yield return null;

            Status = "Trees and street lamps...";
            BuildStreetside();
            yield return null;

            Status = "Finishing...";
            Bake();
            FindSpawn();
            if (car != null) { car.position = SpawnPos; car.rotation = Quaternion.Euler(0f, SpawnYaw, 0f); }
            Ready = true;
            Status = "";
        }

        // ---------- textures ----------
        void MakeTextures()
        {
            if (asphaltMat != null) { asphaltMat = new Material(asphaltMat); asphaltMat.mainTexture = Noise(256, 0.26f, 0.05f, 11, 0f); asphaltMat.mainTextureScale = new Vector2(1f, 1f); }
            if (sidewalkMat != null) { sidewalkMat = new Material(sidewalkMat); sidewalkMat.mainTexture = Concrete(256, 0.62f); }
            if (grassMat != null) { grassMat = new Material(grassMat); grassMat.mainTexture = Noise(256, 0.32f, 0.12f, 29, 0.2f); }
            if (wallMat != null)
            {
                Texture2D fac = Facade();
                Color[] pal = {
                    new Color(0.62f, 0.34f, 0.27f), new Color(0.80f, 0.72f, 0.58f), new Color(0.78f, 0.79f, 0.80f),
                    new Color(0.45f, 0.52f, 0.62f), new Color(0.86f, 0.82f, 0.72f), new Color(0.64f, 0.63f, 0.60f) };
                wallMats = new Material[pal.Length];
                for (int i = 0; i < pal.Length; i++)
                {
                    wallMats[i] = new Material(wallMat);
                    wallMats[i].mainTexture = fac;
                    wallMats[i].SetColor("_BaseColor", pal[i]);
                }
            }
            if (leafMat != null)
            {
                Color[] lc = { new Color(0.22f, 0.40f, 0.14f), new Color(0.30f, 0.46f, 0.16f), new Color(0.38f, 0.42f, 0.14f), new Color(0.18f, 0.34f, 0.16f) };
                leafMats = new Material[lc.Length];
                for (int i = 0; i < lc.Length; i++) { leafMats[i] = new Material(leafMat); leafMats[i].SetColor("_BaseColor", lc[i]); }
            }
        }

        static Texture2D Noise(int s, float baseV, float amp, int seed, float green)
        {
            Texture2D t = new Texture2D(s, s, TextureFormat.RGBA32, true);
            System.Random r = new System.Random(seed);
            Color[] px = new Color[s * s];
            for (int i = 0; i < px.Length; i++)
            {
                float v = baseV + ((float)r.NextDouble() - 0.5f) * amp * 2f;
                if (r.NextDouble() < 0.03) v += 0.12f;
                px[i] = new Color(v * (1f - green * 0.5f), v * (1f + green * 0.4f), v * (1f - green * 0.6f), 1f);
            }
            t.SetPixels(px); t.wrapMode = TextureWrapMode.Repeat; t.filterMode = FilterMode.Bilinear; t.anisoLevel = 8; t.Apply(true);
            return t;
        }

        static Texture2D Concrete(int s, float baseV)
        {
            Texture2D t = new Texture2D(s, s, TextureFormat.RGBA32, true);
            System.Random r = new System.Random(5);
            Color[] px = new Color[s * s];
            for (int y = 0; y < s; y++)
                for (int x = 0; x < s; x++)
                {
                    float v = baseV + ((float)r.NextDouble() - 0.5f) * 0.07f;
                    if (x % 128 < 2 || y % 128 < 2) v *= 0.62f;
                    px[y * s + x] = new Color(v, v * 0.99f, v * 0.96f, 1f);
                }
            t.SetPixels(px); t.wrapMode = TextureWrapMode.Repeat; t.anisoLevel = 8; t.Apply(true);
            return t;
        }

        // one tile = 4 windows wide (12.8 m) x 2 floors high (7 m)
        static Texture2D Facade()
        {
            int W = 256, H = 256;
            Texture2D t = new Texture2D(W, H, TextureFormat.RGBA32, true);
            Color wall = Color.white;
            Color[] px = new Color[W * H];
            System.Random r = new System.Random(3);
            for (int y = 0; y < H; y++)
                for (int x = 0; x < W; x++)
                {
                    int cx = x % 64, cy = y % 128;
                    bool win = cx > 14 && cx < 50 && cy > 30 && cy < 100;
                    bool frame = cx > 11 && cx < 53 && cy > 27 && cy < 103 && !win;
                    float n = 0.94f + (float)r.NextDouble() * 0.06f;
                    Color c = wall * n;
                    if (frame) c = wall * 0.55f;
                    if (win)
                    {
                        float k = 0.10f + 0.10f * (cy / 128f);
                        c = new Color(0.10f + k * 0.5f, 0.14f + k * 0.6f, 0.20f + k * 0.8f, 1f);
                    }
                    c.a = 1f;
                    px[y * W + x] = c;
                }
            t.SetPixels(px); t.wrapMode = TextureWrapMode.Repeat; t.anisoLevel = 8; t.Apply(true);
            return t;
        }

        // ---------- mesh helpers ----------
        MB Get(float x, float z, int slot)
        {
            Vector3Int k = new Vector3Int(Mathf.FloorToInt(x / cellSize), Mathf.FloorToInt(z / cellSize), slot);
            MB m;
            if (!meshes.TryGetValue(k, out m)) { m = new MB(); meshes[k] = m; }
            return m;
        }

        static void Quad(MB m, Vector3 a, Vector3 b, Vector3 c, Vector3 d, Vector3 nrm, Vector2 ua, Vector2 ub, Vector2 uc, Vector2 ud)
        {
            // a,b,c,d go bottom-left, bottom-right, top-right, top-left as seen from the front
            int i = m.v.Count;
            m.v.Add(a); m.v.Add(b); m.v.Add(c); m.v.Add(d);
            m.n.Add(nrm); m.n.Add(nrm); m.n.Add(nrm); m.n.Add(nrm);
            m.uv.Add(ua); m.uv.Add(ub); m.uv.Add(uc); m.uv.Add(ud);
            m.t.Add(i); m.t.Add(i + 3); m.t.Add(i + 2);
            m.t.Add(i); m.t.Add(i + 2); m.t.Add(i + 1);
        }

        static List<Vector2> Offset(List<Vector2> pts, float dist)
        {
            List<Vector2> o = new List<Vector2>(pts.Count);
            for (int i = 0; i < pts.Count; i++)
            {
                Vector2 dPrev = i > 0 ? (pts[i] - pts[i - 1]).normalized : (pts[i + 1] - pts[i]).normalized;
                Vector2 dNext = i < pts.Count - 1 ? (pts[i + 1] - pts[i]).normalized : dPrev;
                Vector2 nPrev = new Vector2(-dPrev.y, dPrev.x);
                Vector2 nNext = new Vector2(-dNext.y, dNext.x);
                Vector2 nn = (nPrev + nNext);
                if (nn.sqrMagnitude < 1e-6f) nn = nPrev; else nn.Normalize();
                float s = Mathf.Clamp(1f / Mathf.Max(0.5f, Vector2.Dot(nn, nPrev)), 1f, 2f);
                o.Add(pts[i] + nn * dist * s);
            }
            return o;
        }

        void Ribbon(MB m, List<Vector2> pts, float width, float y, float vScale)
        {
            if (pts.Count < 2) return;
            List<Vector2> L = Offset(pts, width * 0.5f), R = Offset(pts, -width * 0.5f);
            float dist = 0f;
            for (int i = 0; i < pts.Count - 1; i++)
            {
                float len = (pts[i + 1] - pts[i]).magnitude;
                if (len < 0.01f) continue;
                int b = m.v.Count;
                Vector3 l0 = new Vector3(L[i].x, y, L[i].y), r0 = new Vector3(R[i].x, y, R[i].y);
                Vector3 l1 = new Vector3(L[i + 1].x, y, L[i + 1].y), r1 = new Vector3(R[i + 1].x, y, R[i + 1].y);
                m.v.Add(l0); m.v.Add(r0); m.v.Add(l1); m.v.Add(r1);
                for (int k = 0; k < 4; k++) m.n.Add(Vector3.up);
                float v0 = dist / vScale, v1 = (dist + len) / vScale;
                m.uv.Add(new Vector2(0, v0)); m.uv.Add(new Vector2(1, v0)); m.uv.Add(new Vector2(0, v1)); m.uv.Add(new Vector2(1, v1));
                // L0,L1,R1 and L0,R1,R0 (clockwise from above)
                m.t.Add(b); m.t.Add(b + 2); m.t.Add(b + 3);
                m.t.Add(b); m.t.Add(b + 3); m.t.Add(b + 1);
                dist += len;
            }
        }

        void Dashes(MB m, List<Vector2> pts, float width, float y, float on, float period)
        {
            float D = 0f;
            for (int i = 0; i < pts.Count - 1; i++)
            {
                Vector2 p0 = pts[i], p1 = pts[i + 1];
                float L = (p1 - p0).magnitude;
                if (L < 0.01f) continue;
                Vector2 d = (p1 - p0) / L;
                float a = D, b = D + L;
                int k0 = Mathf.FloorToInt(a / period);
                for (int k = k0; k * period < b; k++)
                {
                    float s0 = Mathf.Max(a, k * period), s1 = Mathf.Min(b, k * period + on);
                    if (s1 <= s0) continue;
                    List<Vector2> seg = new List<Vector2>(2);
                    seg.Add(p0 + d * (s0 - a)); seg.Add(p0 + d * (s1 - a));
                    Ribbon(m, seg, width, y, 4f);
                }
                D = b;
            }
        }

        // ---------- ground, parks, water ----------
        void BuildGround()
        {
            MB g = new MB();
            float S = 9000f;
            AddFlatPoly(g, new Vector2[] { new Vector2(-S, -S), new Vector2(S, -S), new Vector2(S, S), new Vector2(-S, S) }, -0.06f, 18f);
            meshes[new Vector3Int(0, 0, M_GRASS + 100)] = g; // separate big mesh, slot offset keeps it out of the chunk grid

            foreach (Poly pk in map.pk) { Vector2[] pp = ToPts(pk.p); if (pp.Length >= 3) AddFlatPoly(Get(pp[0].x, pp[0].y, M_GRASS), pp, 0.03f, 18f); }
            foreach (Poly w in map.wp) { Vector2[] pp = ToPts(w.p); if (pp.Length >= 3) AddFlatPoly(Get(pp[0].x, pp[0].y, M_WATER), pp, 0.04f, 30f); }
            foreach (Poly w in map.wl)
            {
                Vector2[] pp = ToPts(w.p);
                if (pp.Length >= 2) Ribbon(Get(pp[0].x, pp[0].y, M_WATER), new List<Vector2>(pp), 7f, 0.05f, 30f);
            }
            foreach (Poly rl in map.rail)
            {
                Vector2[] pp = ToPts(rl.p);
                if (pp.Length >= 2) Ribbon(Get(pp[0].x, pp[0].y, M_RAIL), new List<Vector2>(pp), 2.4f, 0.06f, 6f);
            }
        }

        static Vector2[] ToPts(float[] p)
        {
            int n = p.Length / 2;
            if (n > 1 && Mathf.Approximately(p[0], p[(n - 1) * 2]) && Mathf.Approximately(p[1], p[(n - 1) * 2 + 1])) n--;
            Vector2[] r = new Vector2[n];
            for (int i = 0; i < n; i++) r[i] = P(p[i * 2], p[i * 2 + 1]);
            return r;
        }

        void AddFlatPoly(MB m, Vector2[] pp, float y, float uvScale)
        {
            List<int> tri = Triangulator.Triangulate(pp);
            int b = m.v.Count;
            for (int i = 0; i < pp.Length; i++)
            {
                m.v.Add(new Vector3(pp[i].x, y, pp[i].y)); m.n.Add(Vector3.up); m.uv.Add(pp[i] / uvScale);
            }
            for (int i = 0; i + 2 < tri.Count; i += 3) { m.t.Add(b + tri[i]); m.t.Add(b + tri[i + 2]); m.t.Add(b + tri[i + 1]); }
        }

        // ---------- roads ----------
        static float RoadY(string c)
        {
            switch (c)
            {
                case "service": return 0.02f;
                case "residential": case "unclassified": return 0.05f;
                case "tertiary": return 0.08f;
                case "secondary": return 0.11f;
                case "primary": return 0.14f;
                case "motorway": case "motorway_link": return 0.17f;
                default: return 0.2f; // footway etc.
            }
        }

        void BuildRoads()
        {
            foreach (RoadSeg r in map.r)
            {
                if (r.p == null || r.p.Length < 4) continue;
                List<Vector2> pts = new List<Vector2>(r.p.Length / 2);
                for (int i = 0; i + 1 < r.p.Length; i += 2)
                {
                    Vector2 q = P(r.p[i], r.p[i + 1]);
                    if (pts.Count == 0 || (q - pts[pts.Count - 1]).sqrMagnitude > 0.04f) pts.Add(q);
                }
                if (pts.Count < 2) continue;
                bool walk = r.c == "footway" || r.c == "cycleway" || r.c == "path" || r.c == "pedestrian";
                float y = RoadY(r.c);
                float w = Mathf.Max(r.w, 1.5f);
                if (walk) { Ribbon(Get(pts[0].x, pts[0].y, M_SIDE), pts, Mathf.Max(w, 2f), y, 4f); continue; }
                Ribbon(Get(pts[0].x, pts[0].y, M_ASPH), pts, w, y, 8f);
                if (r.c == "service" || w < 6.5f) continue;
                MB white = Get(pts[0].x, pts[0].y, M_WHITE), yel = Get(pts[0].x, pts[0].y, M_YELLOW);
                float my = y + 0.03f;
                if (r.ow == 1)
                {
                    int lanes = Mathf.Max(1, Mathf.RoundToInt(w / 3.6f));
                    for (int k = 1; k < lanes; k++) Dashes(white, Offset(pts, -w * 0.5f + k * (w / lanes)), 0.15f, my, 3f, 9f);
                    Ribbon(white, Offset(pts, w * 0.5f - 0.3f), 0.15f, my, 4f);
                    Ribbon(white, Offset(pts, -w * 0.5f + 0.3f), 0.15f, my, 4f);
                }
                else
                {
                    Ribbon(yel, Offset(pts, 0.14f), 0.12f, my, 4f);
                    Ribbon(yel, Offset(pts, -0.14f), 0.12f, my, 4f);
                    int lanes = Mathf.Max(1, Mathf.RoundToInt(w / 3.6f) / 2);
                    for (int k = 1; k < lanes; k++)
                    {
                        float off = k * (w * 0.5f / lanes);
                        Dashes(white, Offset(pts, off), 0.15f, my, 3f, 9f);
                        Dashes(white, Offset(pts, -off), 0.15f, my, 3f, 9f);
                    }
                    Ribbon(white, Offset(pts, w * 0.5f - 0.3f), 0.15f, my, 4f);
                    Ribbon(white, Offset(pts, -w * 0.5f + 0.3f), 0.15f, my, 4f);
                }
            }
        }

        // ---------- buildings ----------
        float HeightOf(Poly b, int idx, float area)
        {
            if (b.h > 0f) return b.h;
            if (b.lv > 0f) return b.lv * 3.4f;
            System.Random r = new System.Random(idx * 7919 + 13);
            float rnd = (float)r.NextDouble();
            switch (b.k)
            {
                case "house": case "detached": case "semidetached_house": return 5.5f + rnd * 2.5f;
                case "garage": case "garages": case "carport": return 3.2f;
                case "roof": return 4f;
                case "apartments": return 12f + rnd * 14f;
                case "residential": return 7f + rnd * 8f;
                case "commercial": return 8f + rnd * 8f;
                case "retail": return 6f + rnd * 4f;
                case "office": return 18f + rnd * 24f;
                case "industrial": case "warehouse": return 8f + rnd * 4f;
                case "church": return 11f;
                default: return (area > 1500f ? 11f : 6f) + rnd * 9f;
            }
        }

        void BuildBuilding(Poly b, int idx)
        {
            if (b.p == null || b.p.Length < 6) return;
            Vector2[] pts = ToPts(b.p);
            if (pts.Length < 3) return;
            float area = Triangulator.SignedArea(pts);
            if (Mathf.Abs(area) < 6f) return;
            if (area < 0f) Array.Reverse(pts); // make counter-clockwise
            float h = HeightOf(b, idx, Mathf.Abs(area));

            int pal;
            if (h > 38f) pal = (idx % 2 == 0) ? 3 : 2;
            else if (b.k == "house" || b.k == "detached" || b.k == "residential") pal = (idx % 3 == 0) ? 1 : (idx % 3 == 1 ? 0 : 4);
            else pal = idx % 6;
            if (wallMats == null) return;

            MB wall = Get(pts[0].x, pts[0].y, M_WALL0 + pal);
            float u = 0f;
            for (int i = 0; i < pts.Length; i++)
            {
                Vector2 a = pts[i], c = pts[(i + 1) % pts.Length];
                Vector2 d = c - a;
                float len = d.magnitude;
                if (len < 0.05f) continue;
                Vector3 nrm = new Vector3(d.y, 0f, -d.x) / len;
                float u0 = u / 12.8f, u1 = (u + len) / 12.8f, vv = h / 7f;
                Quad(wall, new Vector3(a.x, 0f, a.y), new Vector3(c.x, 0f, c.y), new Vector3(c.x, h, c.y), new Vector3(a.x, h, a.y),
                     nrm, new Vector2(u0, 0f), new Vector2(u1, 0f), new Vector2(u1, vv), new Vector2(u0, vv));
                u += len;
            }
            AddRoof(Get(pts[0].x, pts[0].y, M_ROOF), pts, h);

            // footprint for collisions
            Blocker bl = new Blocker();
            bl.poly = pts; bl.minx = bl.maxx = pts[0].x; bl.minz = bl.maxz = pts[0].y;
            foreach (Vector2 q in pts) { bl.minx = Mathf.Min(bl.minx, q.x); bl.maxx = Mathf.Max(bl.maxx, q.x); bl.minz = Mathf.Min(bl.minz, q.y); bl.maxz = Mathf.Max(bl.maxz, q.y); }
            for (int gx = Mathf.FloorToInt(bl.minx / 100f); gx <= Mathf.FloorToInt(bl.maxx / 100f); gx++)
                for (int gz = Mathf.FloorToInt(bl.minz / 100f); gz <= Mathf.FloorToInt(bl.maxz / 100f); gz++)
                {
                    Vector2Int key = new Vector2Int(gx, gz);
                    List<Blocker> lst;
                    if (!grid.TryGetValue(key, out lst)) { lst = new List<Blocker>(); grid[key] = lst; }
                    lst.Add(bl);
                }
        }

        void AddRoof(MB m, Vector2[] pts, float h)
        {
            List<int> tri = Triangulator.Triangulate(pts);
            int b = m.v.Count;
            for (int i = 0; i < pts.Length; i++) { m.v.Add(new Vector3(pts[i].x, h, pts[i].y)); m.n.Add(Vector3.up); m.uv.Add(pts[i] / 8f); }
            for (int i = 0; i + 2 < tri.Count; i += 3) { m.t.Add(b + tri[i]); m.t.Add(b + tri[i + 2]); m.t.Add(b + tri[i + 1]); }
        }

        public bool IsBlocked(Vector2 p)
        {
            List<Blocker> lst;
            if (!grid.TryGetValue(new Vector2Int(Mathf.FloorToInt(p.x / 100f), Mathf.FloorToInt(p.y / 100f)), out lst)) return false;
            for (int i = 0; i < lst.Count; i++)
            {
                Blocker b = lst[i];
                if (p.x < b.minx || p.x > b.maxx || p.y < b.minz || p.y > b.maxz) continue;
                if (PointInPoly(p, b.poly)) return true;
            }
            return false;
        }

        static bool PointInPoly(Vector2 p, Vector2[] poly)
        {
            bool inside = false;
            for (int i = 0, j = poly.Length - 1; i < poly.Length; j = i++)
            {
                if (((poly[i].y > p.y) != (poly[j].y > p.y)) &&
                    (p.x < (poly[j].x - poly[i].x) * (p.y - poly[i].y) / (poly[j].y - poly[i].y) + poly[i].x))
                    inside = !inside;
            }
            return inside;
        }

        // ---------- trees and lamps ----------
        static Vector3[] sphereV; static int[] sphereT;
        static void MakeSphere()
        {
            if (sphereV != null) return;
            int seg = 8, ring = 5;
            List<Vector3> v = new List<Vector3>(); List<int> t = new List<int>();
            v.Add(new Vector3(0, 1, 0));
            for (int r = 1; r < ring; r++)
            {
                float a = Mathf.PI * r / ring;
                for (int s = 0; s < seg; s++)
                {
                    float b = 2f * Mathf.PI * s / seg + (r % 2) * 0.3f;
                    v.Add(new Vector3(Mathf.Sin(a) * Mathf.Cos(b), Mathf.Cos(a), Mathf.Sin(a) * Mathf.Sin(b)));
                }
            }
            v.Add(new Vector3(0, -1, 0));
            for (int s = 0; s < seg; s++) { t.Add(0); t.Add(1 + (s + 1) % seg); t.Add(1 + s); }
            for (int r = 0; r < ring - 2; r++)
                for (int s = 0; s < seg; s++)
                {
                    int a0 = 1 + r * seg + s, a1 = 1 + r * seg + (s + 1) % seg, b0 = 1 + (r + 1) * seg + s, b1 = 1 + (r + 1) * seg + (s + 1) % seg;
                    t.Add(a0); t.Add(a1); t.Add(b0);
                    t.Add(a1); t.Add(b1); t.Add(b0);
                }
            int last = v.Count - 1, lb = 1 + (ring - 2) * seg;
            for (int s = 0; s < seg; s++) { t.Add(last); t.Add(lb + s); t.Add(lb + (s + 1) % seg); }
            sphereV = v.ToArray(); sphereT = t.ToArray();
        }

        void AddTree(Vector2 p, float s, int variant)
        {
            MakeSphere();
            MB trunk = Get(p.x, p.y, M_TRUNK);
            int tb = trunk.v.Count;
            int sides = 6;
            float tr = 0.2f * s, th = 3.4f * s;
            for (int i = 0; i < sides; i++)
            {
                float a = 2f * Mathf.PI * i / sides;
                Vector3 o = new Vector3(Mathf.Cos(a) * tr, 0, Mathf.Sin(a) * tr);
                trunk.v.Add(new Vector3(p.x + o.x, 0, p.y + o.z)); trunk.v.Add(new Vector3(p.x + o.x * 0.7f, th, p.y + o.z * 0.7f));
                trunk.n.Add(o.normalized); trunk.n.Add(o.normalized); trunk.uv.Add(Vector2.zero); trunk.uv.Add(Vector2.one);
            }
            for (int i = 0; i < sides; i++)
            {
                int a0 = tb + i * 2, a1 = tb + ((i + 1) % sides) * 2;
                trunk.t.Add(a0); trunk.t.Add(a0 + 1); trunk.t.Add(a1 + 1);
                trunk.t.Add(a0); trunk.t.Add(a1 + 1); trunk.t.Add(a1);
            }
            MB leaf = Get(p.x, p.y, M_LEAF0 + (variant % 4));
            int lb = leaf.v.Count;
            float rad = 2.5f * s;
            for (int i = 0; i < sphereV.Length; i++)
            {
                Vector3 q = sphereV[i];
                leaf.v.Add(new Vector3(p.x + q.x * rad, th + 1.2f * s + q.y * rad * 0.85f, p.y + q.z * rad));
                leaf.n.Add(q.normalized); leaf.uv.Add(new Vector2(q.x, q.z));
            }
            for (int i = 0; i < sphereT.Length; i++) leaf.t.Add(lb + sphereT[i]);
        }

        void AddLamp(Vector2 p, Vector2 faceTo)
        {
            MB m = Get(p.x, p.y, M_METAL);
            Vector3 c = new Vector3(p.x, 0, p.y);
            Box(m, c + Vector3.up * 3.6f, new Vector3(0.14f, 7.2f, 0.14f));
            Vector2 dir = (faceTo - p).normalized;
            Vector3 head = c + new Vector3(dir.x * 1.1f, 7.1f, dir.y * 1.1f);
            Box(m, head, new Vector3(0.9f, 0.18f, 0.5f));
            Box(m, c + new Vector3(dir.x * 0.55f, 7.15f, dir.y * 0.55f), new Vector3(1.1f, 0.1f, 0.1f));
        }

        static void Box(MB m, Vector3 c, Vector3 sz)
        {
            Vector3 h = sz * 0.5f;
            Vector3[] f = {
                new Vector3(0,0,1), new Vector3(0,0,-1), new Vector3(1,0,0), new Vector3(-1,0,0), new Vector3(0,1,0), new Vector3(0,-1,0) };
            for (int s = 0; s < 6; s++)
            {
                Vector3 n = f[s];
                Vector3 u = Mathf.Abs(n.y) > 0.5f ? Vector3.right : Vector3.Cross(Vector3.up, n);
                Vector3 v = Vector3.Cross(n, u);
                Vector3 o = c + new Vector3(n.x * h.x, n.y * h.y, n.z * h.z);
                Vector3 ue = new Vector3(u.x * h.x, u.y * h.y, u.z * h.z), ve = new Vector3(v.x * h.x, v.y * h.y, v.z * h.z);
                int b = m.v.Count;
                m.v.Add(o - ue - ve); m.v.Add(o + ue - ve); m.v.Add(o + ue + ve); m.v.Add(o - ue + ve);
                for (int k = 0; k < 4; k++) { m.n.Add(n); }
                m.uv.Add(Vector2.zero); m.uv.Add(Vector2.right); m.uv.Add(Vector2.one); m.uv.Add(Vector2.up);
                Vector3 geo = Vector3.Cross(m.v[b + 1] - m.v[b], m.v[b + 2] - m.v[b]);
                if (Vector3.Dot(geo, n) > 0f) { m.t.Add(b); m.t.Add(b + 1); m.t.Add(b + 2); m.t.Add(b); m.t.Add(b + 2); m.t.Add(b + 3); }
                else { m.t.Add(b); m.t.Add(b + 2); m.t.Add(b + 1); m.t.Add(b); m.t.Add(b + 3); m.t.Add(b + 2); }
            }
        }

        void BuildStreetside()
        {
            int trees = 0, lamps = 0;
            foreach (RoadSeg r in map.r)
            {
                if (r.p == null || r.p.Length < 4) continue;
                bool tree = r.c == "residential" || r.c == "tertiary" || r.c == "secondary" || r.c == "unclassified";
                bool lamp = r.c == "primary" || r.c == "secondary" || r.c == "tertiary";
                if (!tree && !lamp) continue;
                float w = Mathf.Max(r.w, 4f);
                float d = 0f;
                float nextT = tree ? 8f : float.PositiveInfinity;
                float nextL = lamp ? 20f : float.PositiveInfinity;
                for (int i = 0; i + 3 < r.p.Length; i += 2)
                {
                    Vector2 a = P(r.p[i], r.p[i + 1]), b = P(r.p[i + 2], r.p[i + 3]);
                    float L = (b - a).magnitude;
                    if (L < 0.1f) continue;
                    Vector2 dir = (b - a) / L, nrm = new Vector2(-dir.y, dir.x);
                    float segEnd = d + L;
                    int guard = 0;
                    while (guard++ < 200)
                    {
                        float nx = Mathf.Min(nextT, nextL);
                        if (nx >= segEnd) break;
                        if (nextT <= nextL)
                        {
                            Vector2 pos = a + dir * (nextT - d);
                            float side = (trees % 2 == 0) ? 1f : -1f;
                            Vector2 tp = pos + nrm * side * (w * 0.5f + 3.6f + (float)rng.NextDouble());
                            if (trees < 14000 && !IsBlocked(tp)) { AddTree(tp, 0.8f + (float)rng.NextDouble() * 0.7f, rng.Next(4)); trees++; }
                            nextT += 16f + (float)rng.NextDouble() * 10f;
                        }
                        else
                        {
                            Vector2 pos = a + dir * (nextL - d);
                            Vector2 lp = pos + nrm * (w * 0.5f + 1.6f);
                            if (lamps < 5000 && !IsBlocked(lp)) { AddLamp(lp, pos); lamps++; }
                            nextL += 38f;
                        }
                    }
                    d = segEnd;
                }
            }
        }

        // ---------- bake ----------
        void Bake()
        {
            foreach (KeyValuePair<Vector3Int, MB> kv in meshes)
            {
                MB mb = kv.Value;
                if (mb.v.Count == 0) continue;
                int slot = kv.Key.z;
                Material mat = SlotMaterial(slot);
                if (mat == null) continue;
                Mesh me = new Mesh();
                me.indexFormat = IndexFormat.UInt32;
                me.SetVertices(mb.v); me.SetNormals(mb.n); me.SetUVs(0, mb.uv); me.SetTriangles(mb.t, 0);
                me.RecalculateBounds();
                GameObject go = new GameObject("chunk_" + kv.Key.x + "_" + kv.Key.y + "_" + slot);
                go.transform.SetParent(transform, false);
                go.AddComponent<MeshFilter>().sharedMesh = me;
                MeshRenderer mr = go.AddComponent<MeshRenderer>();
                mr.sharedMaterial = mat;
                bool tall = slot >= M_WALL0 && slot < M_LEAF0 || slot >= M_LEAF0 && slot < M_LEAF0 + 10 || slot == M_ROOF || slot == M_METAL || slot == M_TRUNK;
                mr.shadowCastingMode = tall ? ShadowCastingMode.On : ShadowCastingMode.Off;
                mr.receiveShadows = true;
                go.isStatic = true;
            }
            meshes.Clear();
        }

        Material SlotMaterial(int s)
        {
            if (s == M_ASPH) return asphaltMat;
            if (s == M_SIDE) return sidewalkMat;
            if (s == M_WHITE) return markWhiteMat;
            if (s == M_YELLOW) return markYellowMat;
            if (s == M_GRASS || s == M_GRASS + 100) return grassMat;
            if (s == M_WATER) return waterMat;
            if (s == M_ROOF) return roofMat;
            if (s == M_TRUNK) return trunkMat;
            if (s == M_METAL) return metalMat;
            if (s == M_RAIL) return railMat;
            if (s >= M_WALL0 && s < M_WALL0 + 6) return wallMats != null ? wallMats[s - M_WALL0] : null;
            if (s >= M_LEAF0 && s < M_LEAF0 + 4) return leafMats != null ? leafMats[s - M_LEAF0] : null;
            return null;
        }

        void FindSpawn()
        {
            float best = 1e18f; Vector2 bp = Vector2.zero, bd = Vector2.up;
            foreach (RoadSeg r in map.r)
            {
                if (r.c == "footway" || r.c == "cycleway" || r.c == "path" || r.c == "pedestrian" || r.c == "service" || r.c.StartsWith("motorway")) continue;
                if (r.w < 8f) continue;
                for (int i = 0; i + 3 < r.p.Length; i += 2)
                {
                    Vector2 a = P(r.p[i], r.p[i + 1]), b = P(r.p[i + 2], r.p[i + 3]);
                    float d = a.sqrMagnitude;
                    if (d < best && (b - a).magnitude > 15f) { best = d; bp = a + (b - a).normalized * 6f; bd = (b - a).normalized; }
                }
            }
            SpawnPos = new Vector3(bp.x, 0.2f, bp.y);
            SpawnYaw = Mathf.Atan2(bd.x, bd.y) * Mathf.Rad2Deg;
        }
    }
}
