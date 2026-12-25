#if UNITY_EDITOR
using System.IO;
using UnityEditor;
using UnityEngine;

namespace AcrossTheAisle.EditorTools
{
    // Sets the right import options for anything dropped into Assets/Resources/Photoreal/.
    public class PhotorealImport : AssetPostprocessor
    {
        void OnPreprocessTexture()
        {
            if (!assetPath.Contains("/Resources/Photoreal/")) return;
            TextureImporter ti = assetImporter as TextureImporter;
            if (ti == null) return;
            string n = Path.GetFileNameWithoutExtension(assetPath).ToLowerInvariant();
            string ext = Path.GetExtension(assetPath).ToLowerInvariant();

            if (assetPath.Contains("/sky/") || ext == ".hdr" || ext == ".exr")
            {
                ti.textureShape = TextureImporterShape.Texture2D;
                ti.maxTextureSize = 2048;
                ti.mipmapEnabled = false;
                return;
            }
            ti.maxTextureSize = 2048;
            if (n.Contains("dx")) return;
            if (n.Contains("nor")) { ti.textureType = TextureImporterType.NormalMap; return; }
            bool rough = n.Contains("rough") || n.Contains("rgh");
            bool other = n.Contains("disp") || n.Contains("_ao") || n.Contains("arm") || n.Contains("metal");
            if (rough || other) ti.sRGBTexture = false;
            if (!other) { ti.isReadable = true; ti.textureCompression = TextureImporterCompression.Uncompressed; }
        }
    }
}
#endif
