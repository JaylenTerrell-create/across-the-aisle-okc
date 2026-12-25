using UnityEngine;
#if ENABLE_INPUT_SYSTEM && !ENABLE_LEGACY_INPUT_MANAGER
using UnityEngine.InputSystem;
#endif

namespace AcrossTheAisle
{
    // Works whichever Active Input Handling the project uses (Unity 6 templates default to the new one).
    public static class Inp
    {
#if ENABLE_INPUT_SYSTEM && !ENABLE_LEGACY_INPUT_MANAGER
        static bool K(Key k) { return Keyboard.current != null && Keyboard.current[k].isPressed; }
        static bool KD(Key k) { return Keyboard.current != null && Keyboard.current[k].wasPressedThisFrame; }
        public static float Vertical() { return (K(Key.W) || K(Key.UpArrow) ? 1f : 0f) - (K(Key.S) || K(Key.DownArrow) ? 1f : 0f); }
        public static float Horizontal() { return (K(Key.D) || K(Key.RightArrow) ? 1f : 0f) - (K(Key.A) || K(Key.LeftArrow) ? 1f : 0f); }
        public static bool Handbrake() { return K(Key.Space); }
        public static bool Boost() { return K(Key.LeftShift); }
        public static bool Cam() { return KD(Key.C); }
        public static bool Weather() { return KD(Key.T); }
        public static bool Reset() { return KD(Key.R); }
#else
        public static float Vertical() { return Input.GetAxis("Vertical"); }
        public static float Horizontal() { return Input.GetAxis("Horizontal"); }
        public static bool Handbrake() { return Input.GetKey(KeyCode.Space); }
        public static bool Boost() { return Input.GetKey(KeyCode.LeftShift); }
        public static bool Cam() { return Input.GetKeyDown(KeyCode.C); }
        public static bool Weather() { return Input.GetKeyDown(KeyCode.T); }
        public static bool Reset() { return Input.GetKeyDown(KeyCode.R); }
#endif
    }
}
