using System;
using UnityEngine;

namespace AcrossTheAisle
{
    [Serializable] public class Poly { public float[] p; public float h; public float lv; public string k; public string n; }
    [Serializable] public class RoadSeg { public string c; public float w; public string n; public int ow; public int br; public float[] p; }
    [Serializable]
    public class MapData
    {
        public float[] o;
        public Poly[] b;
        public RoadSeg[] r;
        public Poly[] pk;
        public Poly[] wp;
        public Poly[] wl;
        public Poly[] rail;
    }

    public static class MapLoader
    {
        public static MapData Load()
        {
            TextAsset t = Resources.Load<TextAsset>("okc_map");
            if (t == null) { Debug.LogError("okc_map.json missing from Assets/Resources"); return null; }
            return JsonUtility.FromJson<MapData>(t.text);
        }
    }
}
