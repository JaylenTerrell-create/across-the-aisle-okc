using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace AcrossTheAisle
{
    // Arcade car + chase/hood camera + HUD + time-of-day presets.
    public class CarController : MonoBehaviour
    {
        public CityBuilder city;
        public Material paintMat, glassMat, tireMat, headMat, tailMat;
        public Light sun;
        public Material skyMat, panoSkyMat;
        public float modelYaw;
        bool hdri;
        public float maxSpeed = 42f, accel = 16f, brakeForce = 34f;

        float speed, yaw, pitchLean, rollLean, lastSpeed;
        Transform body, camT;
        Transform[] frontPivots = new Transform[2];
        Transform[] spinners = new Transform[4];
        float spin;
        bool hood;
        int preset;
        string[] presetNames = { "Clear noon", "Golden hour", "Overcast and wet" };
        float fps;
        bool inited;

        void Start()
        {
            BuildCar();
            Camera cam = Camera.main;
            if (cam != null)
            {
                camT = cam.transform; cam.nearClipPlane = 0.3f; cam.farClipPlane = 4500f;
                UniversalAdditionalCameraData d = cam.GetUniversalAdditionalCameraData();
                d.renderPostProcessing = true;
                d.antialiasing = AntialiasingMode.SubpixelMorphologicalAntiAliasing;
            }
            UniversalRenderPipelineAsset rp = GraphicsSettings.currentRenderPipeline as UniversalRenderPipelineAsset;
            if (rp != null) rp.shadowDistance = 220f;
            Texture[] hd = Resources.LoadAll<Texture>("Photoreal/sky");
            if (panoSkyMat != null && hd != null && hd.Length > 0)
            {
                panoSkyMat.SetTexture("_MainTex", hd[0]); hdri = true; RenderSettings.skybox = panoSkyMat;
            }
            ApplyPreset(0);
        }

        GameObject Prim(PrimitiveType t, Transform parent, Vector3 pos, Vector3 scale, Material m)
        {
            GameObject g = GameObject.CreatePrimitive(t);
            Destroy(g.GetComponent<Collider>());
            g.transform.SetParent(parent, false);
            g.transform.localPosition = pos; g.transform.localScale = scale;
            if (m != null) g.GetComponent<MeshRenderer>().sharedMaterial = m;
            return g;
        }

        void BuildCar()
        {
            GameObject[] models = Resources.LoadAll<GameObject>("Photoreal/car");
            if (models != null && models.Length > 0 && BuildModel(models[0])) return;
            body = new GameObject("Body").transform; body.SetParent(transform, false);
            Prim(PrimitiveType.Cube, body, new Vector3(0, 0.62f, 0), new Vector3(1.86f, 0.62f, 4.6f), paintMat);
            Prim(PrimitiveType.Cube, body, new Vector3(0, 0.98f, 1.55f), new Vector3(1.8f, 0.14f, 1.4f), paintMat);   // hood
            Prim(PrimitiveType.Cube, body, new Vector3(0, 1.0f, -1.7f), new Vector3(1.8f, 0.2f, 1.0f), paintMat);    // trunk
            Prim(PrimitiveType.Cube, body, new Vector3(0, 1.18f, -0.15f), new Vector3(1.6f, 0.52f, 2.3f), glassMat); // cabin glass
            Prim(PrimitiveType.Cube, body, new Vector3(0, 1.47f, -0.15f), new Vector3(1.62f, 0.07f, 1.9f), paintMat); // roof
            Prim(PrimitiveType.Cube, body, new Vector3(-0.6f, 0.72f, 2.31f), new Vector3(0.5f, 0.14f, 0.05f), headMat);
            Prim(PrimitiveType.Cube, body, new Vector3(0.6f, 0.72f, 2.31f), new Vector3(0.5f, 0.14f, 0.05f), headMat);
            Prim(PrimitiveType.Cube, body, new Vector3(-0.62f, 0.78f, -2.31f), new Vector3(0.5f, 0.14f, 0.05f), tailMat);
            Prim(PrimitiveType.Cube, body, new Vector3(0.62f, 0.78f, -2.31f), new Vector3(0.5f, 0.14f, 0.05f), tailMat);
            Prim(PrimitiveType.Cube, body, new Vector3(0, 0.3f, 0), new Vector3(1.7f, 0.2f, 4.4f), tireMat);          // underbody

            float[] zs = { 1.45f, -1.45f };
            int wi = 0;
            for (int zi = 0; zi < 2; zi++)
                for (int side = -1; side <= 1; side += 2)
                {
                    GameObject pivot = new GameObject("WheelPivot");
                    pivot.transform.SetParent(transform, false);
                    pivot.transform.localPosition = new Vector3(side * 0.93f, 0.36f, zs[zi]);
                    GameObject spinner = new GameObject("Spinner");
                    spinner.transform.SetParent(pivot.transform, false);
                    GameObject wheel = Prim(PrimitiveType.Cylinder, spinner.transform, Vector3.zero, new Vector3(0.72f, 0.14f, 0.72f), tireMat);
                    wheel.transform.localRotation = Quaternion.Euler(0, 0, 90f);
                    if (zi == 0) frontPivots[side < 0 ? 0 : 1] = pivot.transform;
                    spinners[wi++] = spinner.transform;
                }
        }

        bool BuildModel(GameObject prefab)
        {
            Transform bd = new GameObject("Body").transform; bd.SetParent(transform, false);
            GameObject g = Instantiate(prefab, bd);
            g.transform.localPosition = Vector3.zero; g.transform.localRotation = Quaternion.Euler(0f, modelYaw, 0f);
            foreach (Collider c in g.GetComponentsInChildren<Collider>()) Destroy(c);
            Renderer[] rs = g.GetComponentsInChildren<Renderer>();
            if (rs.Length == 0) { Destroy(bd.gameObject); return false; }
            Bounds b = rs[0].bounds; foreach (Renderer r in rs) b.Encapsulate(r.bounds);
            if (b.size.x > b.size.z) { g.transform.localRotation = Quaternion.Euler(0f, modelYaw + 90f, 0f); b = rs[0].bounds; foreach (Renderer r in rs) b.Encapsulate(r.bounds); }
            float s = 4.6f / Mathf.Max(b.size.x, b.size.z, 0.01f);
            g.transform.localScale = g.transform.localScale * s;
            b = rs[0].bounds; foreach (Renderer r in rs) b.Encapsulate(r.bounds);
            g.transform.position += new Vector3(transform.position.x - b.center.x, transform.position.y - b.min.y, transform.position.z - b.center.z);
            body = bd;
            return true;
        }

        void Update()
        {
            if (city == null || !city.Ready) return;
            if (!inited) { inited = true; yaw = city.SpawnYaw; transform.position = city.SpawnPos; }
            float dt = Mathf.Min(Time.deltaTime, 0.05f);
            fps = Mathf.Lerp(fps, 1f / Mathf.Max(Time.unscaledDeltaTime, 0.0001f), 0.05f);

            float th = Inp.Vertical(), st = Inp.Horizontal();
            bool hb = Inp.Handbrake();
            if (th > 0.01f) speed += th * accel * (1f - Mathf.Clamp01(speed / maxSpeed)) * dt;
            else if (th < -0.01f) { if (speed > 0.5f) speed -= brakeForce * dt; else speed += th * accel * 0.5f * dt; }
            else speed -= Mathf.Sign(speed) * Mathf.Min(Mathf.Abs(speed), 3.2f * dt);
            if (hb) speed -= Mathf.Sign(speed) * Mathf.Min(Mathf.Abs(speed), 40f * dt);
            speed = Mathf.Clamp(speed, -11f, maxSpeed);
            if (Inp.Boost()) speed = Mathf.Min(speed + 12f * dt, maxSpeed * 1.25f);

            float steerRad = st * 0.55f * Mathf.Lerp(1f, 0.28f, Mathf.Abs(speed) / 32f);
            float yawRate = speed / 2.9f * Mathf.Tan(steerRad);
            yaw += yawRate * Mathf.Rad2Deg * dt;

            Vector3 fwd = Quaternion.Euler(0, yaw, 0) * Vector3.forward;
            Vector3 np = transform.position + fwd * speed * dt;
            if (Blocked(np, yaw)) { speed *= -0.25f; np = transform.position; }
            transform.position = new Vector3(np.x, 0.2f, np.z);
            transform.rotation = Quaternion.Euler(0, yaw, 0);

            float acc = (speed - lastSpeed) / Mathf.Max(dt, 0.001f); lastSpeed = speed;
            pitchLean = Mathf.Lerp(pitchLean, -Mathf.Clamp(acc, -30f, 30f) * 0.08f, 6f * dt);
            rollLean = Mathf.Lerp(rollLean, -Mathf.Clamp(yawRate * speed * 0.004f, -3f, 3f), 6f * dt);
            body.localRotation = Quaternion.Euler(pitchLean, 0, rollLean);

            spin += speed / 0.36f * Mathf.Rad2Deg * dt;
            foreach (Transform s in spinners) if (s != null) s.localRotation = Quaternion.Euler(spin, 0, 0);
            foreach (Transform f in frontPivots) if (f != null) f.localRotation = Quaternion.Euler(0, steerRad * Mathf.Rad2Deg, 0);

            if (Inp.Cam()) hood = !hood;
            if (Inp.Weather()) { preset = (preset + 1) % presetNames.Length; ApplyPreset(preset); }
            if (Inp.Reset()) { transform.position = city.SpawnPos; yaw = city.SpawnYaw; speed = 0; }

            if (camT != null)
            {
                Vector3 target;
                Quaternion rot = Quaternion.Euler(0, yaw, 0);
                if (hood) { target = transform.position + rot * new Vector3(0f, 1.35f, 0.25f); camT.position = target; camT.rotation = rot * Quaternion.Euler(2f, 0, 0); }
                else
                {
                    target = transform.position + rot * new Vector3(0f, 3.0f + Mathf.Abs(speed) * 0.02f, -7.5f - Mathf.Abs(speed) * 0.08f);
                    camT.position = Vector3.Lerp(camT.position, target, 1f - Mathf.Exp(-7f * dt));
                    Quaternion want = Quaternion.LookRotation((transform.position + Vector3.up * 1.3f + rot * Vector3.forward * 4f) - camT.position, Vector3.up);
                    camT.rotation = Quaternion.Slerp(camT.rotation, want, 1f - Mathf.Exp(-9f * dt));
                }
            }
        }

        bool Blocked(Vector3 p, float y)
        {
            Quaternion r = Quaternion.Euler(0, y, 0);
            Vector3[] pts = { new Vector3(-0.9f, 0, 2.3f), new Vector3(0.9f, 0, 2.3f), new Vector3(-0.9f, 0, -2.3f), new Vector3(0.9f, 0, -2.3f), new Vector3(0, 0, 2.4f) };
            foreach (Vector3 q in pts)
            {
                Vector3 w = p + r * q;
                if (city.IsBlocked(new Vector2(w.x, w.z))) return true;
            }
            return false;
        }

        void ApplyPreset(int i)
        {
            if (sun == null) return;
            if (i == 0) // clear noon
            {
                sun.transform.rotation = Quaternion.Euler(58, -40, 0); sun.color = new Color(1f, 0.96f, 0.9f); sun.intensity = 2.3f;
                SetSky(1.0f, 0.9f, new Color(0.5f, 0.62f, 0.85f)); SetFog(false, new Color(0.7f, 0.78f, 0.9f), 0.0003f);
            }
            else if (i == 1) // golden hour
            {
                sun.transform.rotation = Quaternion.Euler(12, -60, 0); sun.color = new Color(1f, 0.72f, 0.45f); sun.intensity = 2.8f;
                SetSky(1.1f, 1.6f, new Color(0.75f, 0.6f, 0.5f)); SetFog(true, new Color(0.85f, 0.7f, 0.55f), 0.0006f);
            }
            else // overcast and wet: the moody city look
            {
                sun.transform.rotation = Quaternion.Euler(40, -30, 0); sun.color = new Color(0.78f, 0.82f, 0.9f); sun.intensity = 0.9f;
                SetSky(0.55f, 2.2f, new Color(0.45f, 0.48f, 0.52f)); SetFog(true, new Color(0.55f, 0.58f, 0.62f), 0.0011f);
            }
            if (hdri && panoSkyMat != null)
                panoSkyMat.SetColor("_Tint", i == 1 ? new Color(0.62f, 0.5f, 0.38f) : (i == 2 ? new Color(0.47f, 0.49f, 0.51f) : new Color(0.5f, 0.5f, 0.5f)));
            if (city != null && city.Ready) city.SetWet(i == 2);
            DynamicGI.UpdateEnvironment();
        }

        void SetSky(float exposure, float thick, Color tint)
        {
            if (hdri && panoSkyMat != null) { panoSkyMat.SetFloat("_Exposure", exposure); return; }
            if (skyMat == null) return;
            skyMat.SetFloat("_Exposure", exposure); skyMat.SetFloat("_AtmosphereThickness", thick); skyMat.SetColor("_SkyTint", tint);
        }

        void SetFog(bool on, Color c, float density)
        {
            RenderSettings.fog = on; RenderSettings.fogMode = FogMode.ExponentialSquared; RenderSettings.fogColor = c; RenderSettings.fogDensity = density;
        }

        void OnGUI()
        {
            GUIStyle s = new GUIStyle(GUI.skin.label); s.fontSize = 18; s.normal.textColor = Color.white; s.fontStyle = FontStyle.Bold;
            if (city != null && !city.Ready)
            {
                GUI.Label(new Rect(20, Screen.height / 2f - 20, 600, 40), "Building Oklahoma City...  " + city.Status, s);
                return;
            }
            GUI.Label(new Rect(20, 16, 700, 30), "ACROSS THE AISLE  -  Oklahoma City", s);
            s.fontSize = 34; GUI.Label(new Rect(20, Screen.height - 70, 300, 50), Mathf.RoundToInt(Mathf.Abs(speed) * 2.237f) + " mph", s);
            s.fontSize = 13; s.fontStyle = FontStyle.Normal;
            GUI.Label(new Rect(20, 46, 900, 22), "W/S gas+brake  A/D steer  Space handbrake  Shift boost  C camera  T weather: " + presetNames[preset] + "  R reset  |  " + Mathf.RoundToInt(fps) + " fps", s);
        }
    }
}
