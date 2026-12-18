package main

import (
	webview "github.com/jchv/go-webview2"
	"github.com/jchv/go-webview2/webviewloader"
	"os"
	"path/filepath"
	"runtime"
	"syscall"
	"unsafe"
)

func alert(s string) {
	msg, _ := syscall.UTF16PtrFromString(s)
	title, _ := syscall.UTF16PtrFromString("Cyclone Atlas")
	syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(msg)), uintptr(unsafe.Pointer(title)), 0x10)
}
func main() {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	base, e := os.UserCacheDir()
	if e != nil {
		alert(e.Error())
		return
	}
	dir := filepath.Join(base, "CycloneAtlas")
	if e = os.MkdirAll(dir, 0700); e != nil {
		alert(e.Error())
		return
	}
	if v, e := webviewloader.GetInstalledVersion(); e != nil || v == "" {
		alert("Install Microsoft Edge WebView2 Evergreen Runtime, then open Cyclone Atlas again. The Microsoft download link is in START HERE.txt.")
		return
	}
	url, stop, e := serve(dir)
	if e != nil {
		alert(e.Error())
		return
	}
	defer stop()
	metrics := syscall.NewLazyDLL("user32.dll").NewProc("GetSystemMetrics")
	sw, _, _ := metrics.Call(0)
	sh, _, _ := metrics.Call(1)
	width := min(uint(1280), uint(sw)*94/100)
	height := min(uint(840), uint(sh)*88/100)
	w := webview.NewWithOptions(webview.WebViewOptions{AutoFocus: true, DataPath: filepath.Join(dir, "WebView"), WindowOptions: webview.WindowOptions{Title: "Cyclone Atlas", Width: width, Height: height, Center: true, IconId: 1}})
	if w == nil {
		alert("Could not open the atlas window. Check that Microsoft Edge WebView2 Runtime is installed.")
		return
	}
	defer w.Destroy()
	if err := bindCinema(w); err != nil {
		alert(err.Error())
		return
	}
	if err := bindExports(w); err != nil {
		alert(err.Error())
		return
	}
	w.Navigate(url)
	w.Run()
}
