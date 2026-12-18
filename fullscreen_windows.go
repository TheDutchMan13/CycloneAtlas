package main

import (
	"syscall"
	"unsafe"

	webview "github.com/jchv/go-webview2"
)

type winPoint struct{ X, Y int32 }
type winRect struct{ Left, Top, Right, Bottom int32 }
type winPlacement struct {
	Length, Flags, Show uint32
	Min, Max            winPoint
	Normal              winRect
}
type monitorInfo struct {
	Size         uint32
	Bounds, Work winRect
	Flags        uint32
}

// Keep the original placement so Escape also restores a previously maximized window.
func bindCinema(w webview.WebView) error {
	user := syscall.NewLazyDLL("user32.dll")
	getStyle := user.NewProc("GetWindowLongPtrW")
	setStyle := user.NewProc("SetWindowLongPtrW")
	getPlacement := user.NewProc("GetWindowPlacement")
	setPlacement := user.NewProc("SetWindowPlacement")
	setPosition := user.NewProc("SetWindowPos")
	monitorFromWindow := user.NewProc("MonitorFromWindow")
	getMonitor := user.NewProc("GetMonitorInfoW")
	hwnd := uintptr(w.Window())
	var placement winPlacement
	var style uintptr
	full := false
	return w.Bind("atlasCinema", func(on bool) {
		w.Dispatch(func() {
			if full == on {
				return
			}
			const overlappedWindow = 0x00CF0000
			const frameChanged = 0x20
			styleIndex := ^uintptr(15) // GWL_STYLE (-16)
			if on {
				placement.Length = uint32(unsafe.Sizeof(placement))
				m, _, _ := monitorFromWindow.Call(hwnd, 2)
				var info monitorInfo
				info.Size = uint32(unsafe.Sizeof(info))
				ok, _, _ := getPlacement.Call(hwnd, uintptr(unsafe.Pointer(&placement)))
				found, _, _ := getMonitor.Call(m, uintptr(unsafe.Pointer(&info)))
				if ok == 0 || found == 0 {
					return
				}
				style, _, _ = getStyle.Call(hwnd, styleIndex)
				setStyle.Call(hwnd, styleIndex, style&^overlappedWindow)
				r := info.Bounds
				setPosition.Call(hwnd, 0, uintptr(r.Left), uintptr(r.Top), uintptr(r.Right-r.Left), uintptr(r.Bottom-r.Top), frameChanged)
			} else {
				setStyle.Call(hwnd, styleIndex, style)
				setPlacement.Call(hwnd, uintptr(unsafe.Pointer(&placement)))
				setPosition.Call(hwnd, 0, 0, 0, 0, 0, frameChanged|0x1|0x2|0x4)
			}
			full = on
		})
	})
}
