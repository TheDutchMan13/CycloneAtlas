package main

import (
	"cycloneatlas/internal/archive"
	"fmt"
	"log"
	"os"
)

func main() {
	if len(os.Args) != 4 {
		log.Fatal("pack NOAA.csv output.gz source-modification-date")
	}
	src, e := os.Open(os.Args[1])
	if e != nil {
		log.Fatal(e)
	}
	defer src.Close()
	out, e := os.Create(os.Args[2])
	if e != nil {
		log.Fatal(e)
	}
	idx, e := archive.Pack(src, out, os.Args[3], nil)
	if e != nil {
		log.Fatal(e)
	}
	if e = out.Close(); e != nil {
		log.Fatal(e)
	}
	fmt.Printf("%d tracks; %d positions\n", len(idx.Tracks), idx.Points)
}
