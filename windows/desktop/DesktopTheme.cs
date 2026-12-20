using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace MultiverseDesktop
{
    internal static class DesktopTheme
    {
        internal static readonly Color Window = Color.FromArgb(19, 22, 32);
        internal static readonly Color Surface = Color.FromArgb(28, 34, 48);
        internal static readonly Color Selection = Color.FromArgb(45, 54, 76);
        internal static readonly Color Border = Color.FromArgb(58, 67, 89);
        internal static readonly Color Text = Color.FromArgb(224, 232, 251);
        internal static readonly Color MutedText = Color.FromArgb(165, 177, 204);
        internal static readonly Color Accent = Color.FromArgb(49, 61, 97);

        private const int ImmersiveDarkMode = 20;
        private const int BorderColor = 34;
        private const int CaptionColor = 35;
        private const int CaptionTextColor = 36;

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

        internal static bool ApplyCaption(IntPtr handle)
        {
            if (SystemInformation.HighContrast) return false;
            int enabled = 1;
            DwmSetWindowAttribute(handle, ImmersiveDarkMode, ref enabled, sizeof(int));
            bool darkCaption = SetCaptionColor(handle, CaptionColor, Window);
            SetCaptionColor(handle, CaptionTextColor, Text);
            SetCaptionColor(handle, BorderColor, Border);
            return darkCaption;
        }

        private static bool SetCaptionColor(IntPtr handle, int attribute, Color color)
        {
            int nativeColor = ColorTranslator.ToWin32(color);
            return DwmSetWindowAttribute(handle, attribute, ref nativeColor, sizeof(int)) == 0;
        }

        internal static void StyleButton(Button button)
        {
            button.FlatStyle = FlatStyle.Flat;
            button.BackColor = Accent;
            button.ForeColor = Text;
            button.FlatAppearance.BorderColor = Border;
            button.FlatAppearance.MouseOverBackColor = Selection;
            button.FlatAppearance.MouseDownBackColor = Surface;
        }

        internal static void StyleMenu(MenuStrip menu)
        {
            menu.BackColor = Window;
            menu.ForeColor = Text;
            if (!SystemInformation.HighContrast) menu.Renderer = new DarkMenuRenderer();
        }

        private sealed class DarkMenuRenderer : ToolStripProfessionalRenderer
        {
            internal DarkMenuRenderer() : base(new DarkMenuColors())
            {
                RoundedEdges = false;
            }

            protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs args)
            {
                args.TextColor = args.Item.Enabled ? Text : MutedText;
                base.OnRenderItemText(args);
            }
        }

        private sealed class DarkMenuColors : ProfessionalColorTable
        {
            public override Color MenuStripGradientBegin { get { return Window; } }
            public override Color MenuStripGradientEnd { get { return Window; } }
            public override Color ToolStripDropDownBackground { get { return Surface; } }
            public override Color MenuBorder { get { return Border; } }
            public override Color MenuItemBorder { get { return Border; } }
            public override Color MenuItemSelected { get { return Selection; } }
            public override Color MenuItemSelectedGradientBegin { get { return Selection; } }
            public override Color MenuItemSelectedGradientEnd { get { return Selection; } }
            public override Color MenuItemPressedGradientBegin { get { return Surface; } }
            public override Color MenuItemPressedGradientMiddle { get { return Surface; } }
            public override Color MenuItemPressedGradientEnd { get { return Surface; } }
            public override Color ImageMarginGradientBegin { get { return Surface; } }
            public override Color ImageMarginGradientMiddle { get { return Surface; } }
            public override Color ImageMarginGradientEnd { get { return Surface; } }
            public override Color SeparatorDark { get { return Border; } }
            public override Color SeparatorLight { get { return Surface; } }
        }
    }
}
