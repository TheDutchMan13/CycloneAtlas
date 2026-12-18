// Package archive compacts the NOAA IBTrACS v4 CSV into a lossless time-indexed
// record layout, with coordinates rounded to one hundredth of a degree.
package archive

import (
	"bufio"
	"compress/gzip"
	"encoding/binary"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"
)

const URL = "https://www.ncei.noaa.gov/data/international-best-track-archive-for-climate-stewardship-ibtracs/v04r01/access/csv/ibtracs.ALL.list.v04r01.csv"
const PointSize = 14

var epoch = time.Date(1800, 1, 1, 0, 0, 0, 0, time.UTC)

type Track struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	Season  int      `json:"year"`
	Type    string   `json:"type"`
	Basins  []string `json:"basins"`
	Offset  int      `json:"o"`
	Count   int      `json:"n"`
	Sources []uint16 `json:"sources,omitempty"`
	points  []point
}
type point struct {
	Minute        int32
	Lat, Lon      int16
	USA, WMO      uint8
	Pressure      uint16
	Nature, Flags byte
	Source        uint16
}
type Source struct {
	USA   string `json:"usa"`
	WMO   string `json:"wmo"`
	Flags string `json:"flags"`
}
type Index struct {
	Sources  []Source `json:"sources,omitempty"`
	Tracks   []*Track `json:"tracks"`
	Modified string   `json:"modified"`
	Points   int      `json:"points"`
}

func number(s string) float64 {
	n, e := strconv.ParseFloat(strings.TrimSpace(s), 64)
	if e != nil {
		return math.NaN()
	}
	return n
}
func wind(s string) byte {
	n := number(s)
	if n > 0 && n < 255 {
		return byte(math.Round(n))
	}
	return 0
}
func contains(items []string, s string) bool {
	for _, v := range items {
		if v == s {
			return true
		}
	}
	return false
}

func Pack(input io.Reader, output io.Writer, modified string, progress func(int)) (Index, error) {
	var idx Index
	idx.Modified = modified
	r := csv.NewReader(bufio.NewReaderSize(input, 256*1024))
	r.ReuseRecord = true
	header, e := r.Read()
	if e != nil {
		return idx, e
	}
	cols := map[string]int{}
	for i, s := range header {
		cols[strings.TrimSpace(s)] = i
	}
	for _, key := range strings.Fields("SID SEASON BASIN NAME ISO_TIME LAT LON TRACK_TYPE USA_WIND WMO_WIND WMO_PRES USA_PRES NATURE USA_RECORD DIST2LAND LANDFALL") {
		if _, ok := cols[key]; !ok {
			return idx, fmt.Errorf("missing NOAA column %s", key)
		}
	}
	tracks := map[string]*Track{}
	sourceIDs := map[Source]uint16{}
	nature := map[string]byte{"TS": 1, "SS": 2, "ET": 3, "DS": 4, "MX": 5, "NR": 0}
	for {
		row, err := r.Read()
		if err == io.EOF {
			break
		}
		if err != nil {
			return idx, err
		}
		get := func(k string) string { return strings.TrimSpace(row[cols[k]]) }
		id := get("SID")
		if id == "" {
			continue
		}
		lat, lon := number(get("LAT")), number(get("LON"))
		if !(lat >= -90 && lat <= 90 && lon >= -360 && lon <= 360) {
			continue
		}
		if lon > 180 {
			lon -= 360
		}
		if lon < -180 {
			lon += 360
		}
		stamp, err := time.Parse("2006-01-02 15:04:05", get("ISO_TIME"))
		if err != nil {
			return idx, fmt.Errorf("%s has invalid ISO_TIME: %w", id, err)
		}
		t := tracks[id]
		if t == nil {
			y, e := strconv.Atoi(get("SEASON"))
			if e != nil {
				return idx, e
			}
			t = &Track{ID: id, Name: get("NAME"), Season: y, Type: get("TRACK_TYPE")}
			tracks[id] = t
			idx.Tracks = append(idx.Tracks, t)
		}
		basin := get("BASIN")
		if basin != "" && !contains(t.Basins, basin) {
			t.Basins = append(t.Basins, basin)
		}
		p := point{Minute: int32((stamp.Unix() - epoch.Unix()) / 60), Lat: int16(math.Round(lat * 100)), Lon: int16(math.Round(lon * 100)), USA: wind(get("USA_WIND")), WMO: wind(get("WMO_WIND")), Nature: nature[get("NATURE")]}
		if get("USA_RECORD") == "L" {
			p.Flags |= 1
		}
		if number(get("DIST2LAND")) > 0 && number(get("LANDFALL")) == 0 {
			p.Flags |= 2
		}
		pres := number(get("WMO_PRES"))
		if !(pres > 0 && pres < 2000) {
			pres = number(get("USA_PRES"))
			p.Flags |= 4
		}
		if pres > 0 && pres < 2000 {
			p.Pressure = uint16(math.Round(pres))
		}
		source := Source{}
		if i, ok := cols["USA_AGENCY"]; ok {
			source.USA = strings.TrimSpace(row[i])
		}
		if i, ok := cols["WMO_AGENCY"]; ok {
			source.WMO = strings.TrimSpace(row[i])
		}
		if i, ok := cols["IFLAG"]; ok {
			source.Flags = strings.TrimSpace(row[i])
		}
		sourceID, ok := sourceIDs[source]
		if !ok {
			if len(idx.Sources) >= 65536 {
				return idx, errors.New("too many provenance entries")
			}
			sourceID = uint16(len(idx.Sources))
			sourceIDs[source] = sourceID
			idx.Sources = append(idx.Sources, source)
		}
		p.Source = sourceID
		t.points = append(t.points, p)
		idx.Points++
		if progress != nil && idx.Points%25000 == 0 {
			progress(idx.Points)
		}
	}
	if idx.Points == 0 {
		return idx, errors.New("archive has no valid positions")
	}
	sort.Slice(idx.Tracks, func(i, j int) bool { return idx.Tracks[i].ID < idx.Tracks[j].ID })
	offset := 0
	for _, t := range idx.Tracks {
		sort.SliceStable(t.points, func(i, j int) bool { return t.points[i].Minute < t.points[j].Minute })
		for _, p := range t.points {
			t.Sources = append(t.Sources, p.Source)
		}
		t.Offset = offset
		t.Count = len(t.points)
		offset += t.Count
	}
	encoded, e := json.Marshal(idx)
	if e != nil {
		return idx, e
	}
	gz, e := gzip.NewWriterLevel(output, gzip.BestSpeed)
	if e != nil {
		return idx, e
	}
	out := bufio.NewWriterSize(gz, 256*1024)
	if _, e = out.WriteString("CYAT0001"); e != nil {
		return idx, e
	}
	if e = binary.Write(out, binary.LittleEndian, uint32(len(encoded))); e != nil {
		return idx, e
	}
	if _, e = out.Write(encoded); e != nil {
		return idx, e
	}
	var b [PointSize]byte
	for _, t := range idx.Tracks {
		for _, p := range t.points {
			binary.LittleEndian.PutUint32(b[0:], uint32(p.Minute))
			binary.LittleEndian.PutUint16(b[4:], uint16(p.Lat))
			binary.LittleEndian.PutUint16(b[6:], uint16(p.Lon))
			b[8] = p.USA
			b[9] = p.WMO
			binary.LittleEndian.PutUint16(b[10:], p.Pressure)
			b[12] = p.Nature
			b[13] = p.Flags
			if _, e = out.Write(b[:]); e != nil {
				return idx, e
			}
		}
		t.points = nil
	}
	if e = out.Flush(); e != nil {
		return idx, e
	}
	return idx, gz.Close()
}
