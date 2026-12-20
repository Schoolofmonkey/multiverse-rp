import argparse
import os
from pathlib import Path
from subprocess import run
from zipfile import ZIP_DEFLATED, ZipFile


HERE = Path(__file__).resolve().parent
BUILD = HERE / "build"
OUTPUTS = HERE.parents[1] / "outputs"
SDK_VERSION = "1.0.4022.49"
FRAMEWORK = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319"
SDK_PARTS = {
    "Microsoft.Web.WebView2.Core.dll": "lib/net462/Microsoft.Web.WebView2.Core.dll",
    "Microsoft.Web.WebView2.WinForms.dll": "lib/net462/Microsoft.Web.WebView2.WinForms.dll",
    "WebView2Loader.dll": "runtimes/win-x64/native/WebView2Loader.dll",
    "WebView2-LICENSE.txt": "LICENSE.txt",
    "WebView2-NOTICE.txt": "NOTICE.txt",
}


def prepare():
    sdk = HERE / f"webview2.{SDK_VERSION}.nupkg"
    if not sdk.is_file():
        name = f"microsoft.web.webview2.{SDK_VERSION}.nupkg"
        url = f"https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/{SDK_VERSION}/{name}"
        run(["curl.exe", "--fail", "--location", "--output", str(sdk), url], check=True)
    BUILD.mkdir(exist_ok=True)
    with ZipFile(sdk) as files:
        for filename, entry in SDK_PARTS.items():
            (BUILD / filename).write_bytes(files.read(entry))


def compile_app(filename, smoke=False):
    sources = ["Program.cs", "MultiverseWindow.cs", "DesktopTheme.cs"]
    references = ["System.dll", "System.Core.dll", "System.Drawing.dll", "System.Windows.Forms.dll"]
    if smoke:
        references.append("System.Web.Extensions.dll")
    command = [
        str(FRAMEWORK / "csc.exe"), "/nologo", "/target:" + ("exe" if smoke else "winexe"),
        "/platform:x64", "/optimize+", "/codepage:65001", "/out:" + str(BUILD / filename),
        "/win32icon:" + str(HERE / "Multiverse.ico"),
        "/win32manifest:" + str(HERE / "application.manifest"),
        *("/reference:" + str(FRAMEWORK / name) for name in references),
        *("/reference:" + str(BUILD / name) for name in SDK_PARTS if name.endswith(".dll") and name != "WebView2Loader.dll"),
    ]
    if smoke:
        command.append("/main:MultiverseDesktop.SmokeTest")
        sources.append("SmokeTest.cs")
    run([*command, *(str(HERE / name) for name in sources)], check=True)
    (BUILD / (filename + ".config")).write_bytes((HERE / "App.config").read_bytes())


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--smoke", action="store_true")
    args = parser.parse_args()
    prepare()
    executable = "Multiverse RP.exe"
    compile_app(executable)
    if args.smoke:
        compile_app("MultiverseDesktopSmoke.exe", smoke=True)
        return
    OUTPUTS.mkdir(exist_ok=True)
    output = OUTPUTS / "Multiverse-RP-Windows-Desktop-v64.zip"
    with ZipFile(output, "w", ZIP_DEFLATED) as archive:
        for name in [executable, executable + ".config", *SDK_PARTS]:
            archive.write(BUILD / name, name)
        archive.write(HERE / "README.txt", "README.txt")
    with ZipFile(output) as archive:
        assert archive.testzip() is None
    print(output)


if __name__ == "__main__":
    main()
