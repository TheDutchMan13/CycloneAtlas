package main

import (
	"embed"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"cycloneatlas/internal/archive"
)

//go:embed ui/*
var files embed.FS

type updateStatus struct {
	Busy    bool   `json:"busy"`
	Message string `json:"message"`
	Changed bool   `json:"changed"`
}
type localApp struct {
	dir   string
	mu    sync.Mutex
	state updateStatus
}

func (a *localApp) status() updateStatus { a.mu.Lock(); defer a.mu.Unlock(); return a.state }
func (a *localApp) set(s updateStatus)   { a.mu.Lock(); a.state = s; a.mu.Unlock() }
func (a *localApp) refresh() {
	err := a.download()
	if err != nil {
		a.set(updateStatus{Message: "Update failed. Your existing archive is available. " + err.Error()})
	}
}
func (a *localApp) download() error {
	client := http.Client{Timeout: 12 * time.Minute}
	current := time.Date(2026, 12, 13, 15, 4, 40, 0, time.UTC)
	dest := filepath.Join(a.dir, "archive.gz")
	if inf, e := os.Stat(dest); e == nil && inf.ModTime().After(current) {
		current = inf.ModTime()
	}
	req, e := http.NewRequest("GET", archive.URL, nil)
	if e != nil {
		return e
	}
	req.Header.Set("If-Modified-Since", current.UTC().Format(http.TimeFormat))
	res, e := client.Do(req)
	if e != nil {
		return e
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusNotModified {
		a.set(updateStatus{Message: "Your archive is up to date."})
		return nil
	}
	if res.StatusCode != 200 {
		return fmt.Errorf("NOAA returned %s", res.Status)
	}
	modified, e := http.ParseTime(res.Header.Get("Last-Modified"))
	if e != nil {
		return fmt.Errorf("NOAA supplied no valid revision timestamp")
	}
	if !modified.After(current) {
		a.set(updateStatus{Message: "Your archive is up to date."})
		return nil
	}
	tmp, e := os.CreateTemp(a.dir, "snapshot-*.tmp")
	if e != nil {
		return e
	}
	defer os.Remove(tmp.Name())
	idx, e := archive.Pack(res.Body, tmp, modified.UTC().Format("2006-01-02"), func(n int) {
		a.set(updateStatus{Busy: true, Message: fmt.Sprintf("Reading NOAA archive · %d positions", n)})
	})
	if e == nil {
		e = tmp.Sync()
	}
	closeErr := tmp.Close()
	if e != nil {
		return e
	}
	if closeErr != nil {
		return closeErr
	}
	if len(idx.Tracks) < 10000 || idx.Points < 600000 {
		return fmt.Errorf("download was smaller than the expected global archive")
	}
	if e = os.Chtimes(tmp.Name(), modified, modified); e != nil {
		return e
	}
	if e = os.Rename(tmp.Name(), dest); e != nil {
		return e
	}
	a.set(updateStatus{Changed: true, Message: "New archive saved. Reopen the atlas to use it."})
	return nil
}
func serve(dir string) (string, func(), error) {
	ln, e := net.Listen("tcp4", "127.0.0.1:0")
	if e != nil {
		return "", nil, e
	}
	host := ln.Addr().String()
	url := "http://" + host
	a := &localApp{dir: dir}
	sub, _ := fs.Sub(files, "ui")
	static := http.FileServer(http.FS(sub))
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != host {
			http.Error(w, "Invalid host", 403)
			return
		}
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
		switch r.URL.Path {
		case "/api/appearance", "/api/workspace", "/api/collections":
			w.Header().Set("Content-Type", "application/json")
			kind := strings.TrimPrefix(r.URL.Path, "/api/")
			config := filepath.Join(dir, kind+".json")
			limit := int64(4096)
			if kind == "collections" {
				limit = 256 * 1024 * 1024
			}
			if kind == "workspace" {
				limit = 32768
			}
			if r.Method == "GET" {
				a.mu.Lock()
				content, err := os.ReadFile(config)
				a.mu.Unlock()
				if err != nil {
					w.Write([]byte("{}"))
					return
				}
				w.Write(content)
				return
			}
			if r.Method != "POST" {
				http.Error(w, "Method", 405)
				return
			}
			if r.Header.Get("Origin") != url || r.Header.Get("X-Atlas") != "refresh" {
				http.Error(w, "Invalid request", 403)
				return
			}
			var value map[string]json.RawMessage
			if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, limit)).Decode(&value); err != nil || value == nil {
				http.Error(w, "Invalid appearance", 400)
				return
			}
			encoded, err := json.Marshal(value)
			if err != nil {
				http.Error(w, "Invalid appearance", 400)
				return
			}
			a.mu.Lock()
			err = writeAppearance(config, encoded)
			a.mu.Unlock()
			if err != nil {
				http.Error(w, "Could not save appearance", 500)
				return
			}
			w.Write([]byte("{}"))
		case "/api/update":
			w.Header().Set("Content-Type", "application/json")
			if r.Method == "POST" {
				if r.Header.Get("Origin") != url || r.Header.Get("X-Atlas") != "refresh" {
					http.Error(w, "Invalid request", 403)
					return
				}
				a.mu.Lock()
				start := !a.state.Busy
				if start {
					a.state = updateStatus{Busy: true, Message: "Contacting NOAA…"}
				}
				a.mu.Unlock()
				if start {
					go a.refresh()
				}
			} else if r.Method != "GET" {
				http.Error(w, "Method", 405)
				return
			}
			json.NewEncoder(w).Encode(a.status())
		case "/archive":
			w.Header().Set("Content-Type", "application/octet-stream")
			w.Header().Set("Content-Encoding", "gzip")
			f, e := os.Open(filepath.Join(dir, "archive.gz"))
			if e == nil {
				info, err := f.Stat()
				if err != nil || !info.ModTime().After(time.Date(2026, 12, 13, 15, 4, 40, 0, time.UTC)) {
					f.Close()
					e = fmt.Errorf("bundled revision preferred")
				}
			}
			if e == nil {
				defer f.Close()
				io.Copy(w, f)
				return
			}
			b, e := files.ReadFile("ui/snapshot.gz")
			if e != nil {
				http.Error(w, "Missing snapshot", 500)
				return
			}
			w.Write(b)
		default:
			if r.Method != "GET" && r.Method != "HEAD" {
				http.Error(w, "Method", 405)
				return
			}
			if strings.HasSuffix(r.URL.Path, ".gz") {
				http.NotFound(w, r)
				return
			}
			// Windows file associations can override MIME types for JavaScript modules.
			switch filepath.Ext(r.URL.Path) {
			case ".js":
				w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
			case ".css":
				w.Header().Set("Content-Type", "text/css; charset=utf-8")
			}
			static.ServeHTTP(w, r)
		}
	})
	srv := &http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second}
	go srv.Serve(ln)
	return url, func() { srv.Close() }, nil
}

// Write beside the destination so an interrupted save preserves the previous file.
func writeAppearance(path string, content []byte) error {
	file, err := os.CreateTemp(filepath.Dir(path), "appearance-*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	if _, err = file.Write(content); err != nil {
		file.Close()
		return err
	}
	if err = file.Sync(); err != nil {
		file.Close()
		return err
	}
	if err = file.Close(); err != nil {
		return err
	}
	return os.Rename(file.Name(), path)
}
