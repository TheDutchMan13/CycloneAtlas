package main

import (
	"encoding/base64"
	"fmt"
	webview "github.com/jchv/go-webview2"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

type openFileName struct {
	Size                      uint32
	Owner, Instance           uintptr
	Filter, CustomFilter      *uint16
	MaxCustom, FilterIndex    uint32
	File                      *uint16
	MaxFile                   uint32
	FileTitle                 *uint16
	MaxFileTitle              uint32
	InitialDir, Title         *uint16
	Flags                     uint32
	FileOffset, FileExtension uint16
	DefaultExtension          *uint16
	CustomData, Hook          uintptr
	Template                  *uint16
	Reserved                  uintptr
	ReservedWord, FlagsEx     uint32
}

func bindExports(w webview.WebView) error {
	return w.Bind("atlasSaveFile", func(name, encoded string) (bool, error) {
		extension := strings.ToLower(filepath.Ext(name))
		if extension != ".csv" && extension != ".png" {
			return false, fmt.Errorf("unsupported export")
		}
		name = filepath.Base(name)
		buffer := make([]uint16, 32768)
		initial, _ := syscall.UTF16FromString(name)
		copy(buffer, initial)
		title, _ := syscall.UTF16PtrFromString("Save Cyclone Atlas export")
		var filter []uint16
		for _, r := range "Export files\x00*" + extension + "\x00All files\x00*.*\x00\x00" {
			filter = append(filter, uint16(r))
		}
		def, _ := syscall.UTF16PtrFromString(strings.TrimPrefix(extension, "."))
		dialog := openFileName{DefaultExtension: def, Owner: uintptr(w.Window()), Filter: &filter[0], File: &buffer[0], MaxFile: uint32(len(buffer)), Title: title, Flags: 0x2 | 0x800 | 0x80000}
		dialog.Size = uint32(unsafe.Sizeof(dialog))
		ok, _, _ := syscall.NewLazyDLL("comdlg32.dll").NewProc("GetSaveFileNameW").Call(uintptr(unsafe.Pointer(&dialog)))
		if ok == 0 {
			code, _, _ := syscall.NewLazyDLL("comdlg32.dll").NewProc("CommDlgExtendedError").Call()
			if code != 0 {
				return false, fmt.Errorf("Windows save dialog error 0x%x", code)
			}
			return false, nil
		}
		bytes, err := base64.StdEncoding.DecodeString(encoded)
		if err != nil {
			return false, err
		}
		path := syscall.UTF16ToString(buffer)
		tmp, err := os.CreateTemp(filepath.Dir(path), ".cyclone-export-*.tmp")
		if err != nil {
			return false, err
		}
		defer os.Remove(tmp.Name())
		if _, err = tmp.Write(bytes); err != nil {
			tmp.Close()
			return false, err
		}
		if err = tmp.Sync(); err != nil {
			tmp.Close()
			return false, err
		}
		if err = tmp.Close(); err != nil {
			return false, err
		}
		if err = os.Rename(tmp.Name(), path); err != nil {
			return false, err
		}
		return true, nil
	})
}
