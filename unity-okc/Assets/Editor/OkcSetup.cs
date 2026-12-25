#if UNITY_EDITOR
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;
using UnityEngine.SceneManagement;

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
            cc.paintMat = paint; cc.glassMat = glass; cc.tireMat = tire; cc.headMat = head; cc.tailMat = tail; cc.sun = sun; cc.skyMat = sky;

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
