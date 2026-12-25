#if UNITY_EDITOR
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;
using UnityEngine.SceneManagement;
using System.Collections.Generic;

namespace AcrossTheAisle.EditorTools
{
    public static class OkcSetup
    {
        const string Mats = "Assets/Materials";

        static Material Mk(string name, Color c, float smooth, float metal, Color? emission = null)
        {
            Shader sh = Shader.Find("Universal Render Pipeline/Lit");
            Material m = new Material(sh);
            m.SetColor("_BaseColor", c);
            m.SetFloat("_Smoothness", smooth);
            m.SetFloat("_Metallic", metal);
            if (emission.HasValue) { m.EnableKeyword("_EMISSION"); m.SetColor("_EmissionColor", emission.Value); m.globalIlluminationFlags = MaterialGlobalIlluminationFlags.RealtimeEmissive; }
            AssetDatabase.CreateAsset(m, Mats + "/" + name + ".mat");
            return m;
        }

        static void Norm(Material m)
        {
            m.EnableKeyword("_NORMALMAP"); m.EnableKeyword("_SMOOTHNESS_TEXTURE_ALBEDO_CHANNEL_A");
            m.SetFloat("_SmoothnessTextureChannel", 1f); EditorUtility.SetDirty(m);
        }

        static void SetI(SerializedObject so, string n, int v) { SerializedProperty p = so.FindProperty(n); if (p != null) p.intValue = v; }
        static void SetB(SerializedObject so, string n, bool v) { SerializedProperty p = so.FindProperty(n); if (p != null) p.boolValue = v; }
        static void SetF(SerializedObject so, string n, float v) { SerializedProperty p = so.FindProperty(n); if (p != null) p.floatValue = v; }

        // Best effort: high-quality shadows, MSAA, HDR and SSAO on every URP quality level. Failures only warn.
        static void TuneRenderPipeline()
        {
            try
            {
                HashSet<UniversalRenderPipelineAsset> done = new HashSet<UniversalRenderPipelineAsset>();
                for (int i = 0; i < QualitySettings.names.Length; i++)
                {
                    UniversalRenderPipelineAsset rp = QualitySettings.GetRenderPipelineAssetAt(i) as UniversalRenderPipelineAsset;
                    if (rp == null || !done.Add(rp)) continue;
                    SerializedObject so = new SerializedObject(rp);
                    SetI(so, "m_MSAA", 4); SetI(so, "m_MainLightShadowmapResolution", 4096); SetI(so, "m_ShadowCascadeCount", 4);
                    SetB(so, "m_SoftShadowsSupported", true); SetB(so, "m_SupportsHDR", true); SetF(so, "m_ShadowDistance", 250f);
                    so.ApplyModifiedPropertiesWithoutUndo();
                    EditorUtility.SetDirty(rp);
                    AddSSAO(rp);
                }
                QualitySettings.SetQualityLevel(QualitySettings.names.Length - 1);
            }
            catch (System.Exception e) { Debug.LogWarning("Quality tuning skipped: " + e.Message + " (set shadows/SSAO by hand if you want them)"); }
        }

        static void AddSSAO(UniversalRenderPipelineAsset rp)
        {
            SerializedObject so = new SerializedObject(rp);
            SerializedProperty list = so.FindProperty("m_RendererDataList");
            if (list == null || list.arraySize == 0) return;
            ScriptableObject rd = list.GetArrayElementAtIndex(0).objectReferenceValue as ScriptableObject;
            if (rd == null) return;
            SerializedObject rso = new SerializedObject(rd);
            SerializedProperty feats = rso.FindProperty("m_RendererFeatures"), map = rso.FindProperty("m_RendererFeatureMap");
            if (feats == null || map == null) return;
            for (int i = 0; i < feats.arraySize; i++)
                if (feats.GetArrayElementAtIndex(i).objectReferenceValue is ScreenSpaceAmbientOcclusion) return;
            ScreenSpaceAmbientOcclusion f = ScriptableObject.CreateInstance<ScreenSpaceAmbientOcclusion>();
            f.name = "ScreenSpaceAmbientOcclusion";
            AssetDatabase.AddObjectToAsset(f, rd);
            string guid; long lid;
            if (!AssetDatabase.TryGetGUIDAndLocalFileIdentifier(f, out guid, out lid)) return;
            feats.arraySize++; feats.GetArrayElementAtIndex(feats.arraySize - 1).objectReferenceValue = f;
            map.arraySize++; map.GetArrayElementAtIndex(map.arraySize - 1).longValue = lid;
            rso.ApplyModifiedPropertiesWithoutUndo();
            EditorUtility.SetDirty(rd); AssetDatabase.SaveAssets();
        }

        [MenuItem("Across the Aisle/4 - Fix pink materials in Photoreal folder")]
        public static void FixPink()
        {
            Shader lit = Shader.Find("Universal Render Pipeline/Lit"); int n = 0;
            foreach (string g in AssetDatabase.FindAssets("t:Material", new[] { "Assets/Resources/Photoreal" }))
            {
                Material m = AssetDatabase.LoadAssetAtPath<Material>(AssetDatabase.GUIDToAssetPath(g));
                if (m == null || m.shader == lit) continue;
                Texture main = m.HasProperty("_MainTex") ? m.GetTexture("_MainTex") : null;
                Color c = m.HasProperty("_Color") ? m.GetColor("_Color") : Color.white;
                Texture bump = m.HasProperty("_BumpMap") ? m.GetTexture("_BumpMap") : null;
                float gl = m.HasProperty("_Glossiness") ? m.GetFloat("_Glossiness") : 0.5f;
                float me = m.HasProperty("_Metallic") ? m.GetFloat("_Metallic") : 0f;
                m.shader = lit; m.SetTexture("_BaseMap", main); m.SetColor("_BaseColor", c);
                if (bump != null) { m.SetTexture("_BumpMap", bump); m.EnableKeyword("_NORMALMAP"); }
                m.SetFloat("_Smoothness", gl); m.SetFloat("_Metallic", me);
                EditorUtility.SetDirty(m); n++;
            }
            AssetDatabase.SaveAssets();
            Debug.Log("Converted " + n + " material(s) to URP Lit. For a model's own materials: select the model, Materials tab, Extract Materials into Assets/Resources/Photoreal/car, then run this again.");
        }

        [MenuItem("Across the Aisle/1 - Create scene (run once)")]
        public static void CreateScene()
        {
            if (GraphicsSettings.currentRenderPipeline == null)
            {
                EditorUtility.DisplayDialog("Needs the URP template",
                    "This project has no Universal Render Pipeline asset.\n\nCreate the project from the 'Universal 3D' template in Unity Hub, then copy the Assets folder in.", "OK");
                return;
            }
            Directory.CreateDirectory(Mats); Directory.CreateDirectory("Assets/Scenes");
            TuneRenderPipeline();
            AssetDatabase.Refresh();

            Material asph = Mk("Asphalt", Color.white, 0.25f, 0f);
            Material side = Mk("Sidewalk", Color.white, 0.18f, 0f);
            Material white = Mk("MarkWhite", new Color(0.92f, 0.92f, 0.9f), 0.2f, 0f);
            Material yellow = Mk("MarkYellow", new Color(0.95f, 0.75f, 0.1f), 0.2f, 0f);
            Material grass = Mk("Grass", Color.white, 0.05f, 0f);
            Material water = Mk("Water", new Color(0.12f, 0.26f, 0.36f), 0.92f, 0f);
            Material roof = Mk("Roof", new Color(0.24f, 0.24f, 0.26f), 0.15f, 0f);
            Material wall = Mk("Wall", Color.white, 0.3f, 0f);
            Material trunk = Mk("Trunk", new Color(0.22f, 0.16f, 0.11f), 0.05f, 0f);
            Material leaf = Mk("Leaf", new Color(0.25f, 0.42f, 0.15f), 0.08f, 0f);
            Material metal = Mk("Metal", new Color(0.12f, 0.12f, 0.13f), 0.55f, 0.6f);
            Material rail = Mk("Rail", new Color(0.18f, 0.16f, 0.15f), 0.1f, 0f);
            Material paint = Mk("CarPaint", new Color(0.05f, 0.62f, 0.55f), 0.88f, 0.55f);
            Material glass = Mk("CarGlass", new Color(0.04f, 0.06f, 0.09f), 0.97f, 0.9f);
            Material tire = Mk("CarTire", new Color(0.04f, 0.04f, 0.045f), 0.15f, 0f);
            Material head = Mk("CarHead", new Color(1f, 0.96f, 0.85f), 0.8f, 0f, new Color(2.2f, 2.1f, 1.8f));
            Material tail = Mk("CarTail", new Color(0.7f, 0.04f, 0.04f), 0.8f, 0f, new Color(1.8f, 0.1f, 0.08f));

            Norm(asph); Norm(side); Norm(grass); Norm(wall);
            foreach (string d in new[] { "asphalt", "sidewalk", "grass", "sky", "car" }) Directory.CreateDirectory("Assets/Resources/Photoreal/" + d);
            Material pano = new Material(Shader.Find("Skybox/Panoramic"));
            pano.SetFloat("_Mapping", 1f); pano.SetFloat("_ImageType", 0f);
            AssetDatabase.CreateAsset(pano, Mats + "/SkyPano.mat");
            Material sky = new Material(Shader.Find("Skybox/Procedural"));
            sky.SetFloat("_SunSize", 0.05f); sky.SetFloat("_AtmosphereThickness", 1f);
            AssetDatabase.CreateAsset(sky, Mats + "/Sky.mat");

            Scene sc = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

            GameObject camGO = new GameObject("Main Camera"); camGO.tag = "MainCamera";
            camGO.AddComponent<Camera>().clearFlags = CameraClearFlags.Skybox;
            camGO.AddComponent<AudioListener>();
            camGO.AddComponent<UniversalAdditionalCameraData>();
            camGO.transform.position = new Vector3(0, 6, -10);

            GameObject sunGO = new GameObject("Sun");
            Light sun = sunGO.AddComponent<Light>();
            sun.type = LightType.Directional; sun.shadows = LightShadows.Soft; sun.intensity = 2.3f;
            sunGO.transform.rotation = Quaternion.Euler(58, -40, 0);
            RenderSettings.sun = sun; RenderSettings.skybox = sky;
            RenderSettings.ambientMode = AmbientMode.Skybox;

            VolumeProfile prof = ScriptableObject.CreateInstance<VolumeProfile>();
            AssetDatabase.CreateAsset(prof, "Assets/Materials/OkcVolume.asset");
            Bloom bloom = prof.Add<Bloom>(true); bloom.threshold.Override(1.0f); bloom.intensity.Override(0.45f); bloom.scatter.Override(0.6f);
            Tonemapping tm = prof.Add<Tonemapping>(true); tm.mode.Override(TonemappingMode.ACES);
            ColorAdjustments ca = prof.Add<ColorAdjustments>(true); ca.contrast.Override(10f); ca.saturation.Override(4f); ca.postExposure.Override(0.1f);
            Vignette vg = prof.Add<Vignette>(true); vg.intensity.Override(0.22f); vg.smoothness.Override(0.5f);
            foreach (VolumeComponent vc in prof.components) AssetDatabase.AddObjectToAsset(vc, prof);
            EditorUtility.SetDirty(prof);
            GameObject volGO = new GameObject("Post Processing");
            Volume vol = volGO.AddComponent<Volume>(); vol.isGlobal = true; vol.sharedProfile = prof;

            GameObject carGO = new GameObject("Car");
            CarController cc = carGO.AddComponent<CarController>();
            cc.paintMat = paint; cc.glassMat = glass; cc.tireMat = tire; cc.headMat = head; cc.tailMat = tail; cc.sun = sun; cc.skyMat = sky; cc.panoSkyMat = pano;

            GameObject cityGO = new GameObject("City");
            CityBuilder cb = cityGO.AddComponent<CityBuilder>();
            cb.asphaltMat = asph; cb.sidewalkMat = side; cb.markWhiteMat = white; cb.markYellowMat = yellow; cb.grassMat = grass; cb.waterMat = water;
            cb.roofMat = roof; cb.wallMat = wall; cb.trunkMat = trunk; cb.leafMat = leaf; cb.metalMat = metal; cb.railMat = rail; cb.car = carGO.transform;
            cc.city = cb;

            PlayerSettings.colorSpace = ColorSpace.Linear;
            string path = "Assets/Scenes/Main.unity";
            EditorSceneManager.SaveScene(sc, path);
            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(path, true) };
            AssetDatabase.SaveAssets();
            EditorUtility.DisplayDialog("Scene created", "Press the Play button. The city takes a few seconds to build.", "OK");
        }

        [MenuItem("Across the Aisle/3 - Do everything (scene + web build)")]
        public static void DoAll() { CreateScene(); if (File.Exists("Assets/Scenes/Main.unity")) BuildWebGL(); }

        [MenuItem("Across the Aisle/2 - Build for web (WebGL)")]
        public static void BuildWebGL()
        {
            PlayerSettings.productName = "Across the Aisle OKC";
            PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Gzip;
            PlayerSettings.WebGL.decompressionFallback = true;
            PlayerSettings.WebGL.dataCaching = true;
            PlayerSettings.colorSpace = ColorSpace.Linear;
            BuildPlayerOptions o = new BuildPlayerOptions();
            o.scenes = new[] { "Assets/Scenes/Main.unity" };
            o.locationPathName = "Build/WebGL";
            o.target = BuildTarget.WebGL;
            o.options = BuildOptions.None;
            UnityEditor.Build.Reporting.BuildReport rep = BuildPipeline.BuildPlayer(o);
            Debug.Log("WebGL build: " + rep.summary.result + ", " + (rep.summary.totalSize / 1048576) + " MB, folder: Build/WebGL");
            if (rep.summary.result == UnityEditor.Build.Reporting.BuildResult.Succeeded) EditorUtility.RevealInFinder("Build/WebGL");
        }
    }
}
#endif
