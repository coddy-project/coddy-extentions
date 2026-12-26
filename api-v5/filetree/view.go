package main

import (
	"path"
	"strconv"
	"strings"
)

type obj = map[string]any

type payload struct {
	Directory, Preview string
	Facts              struct{ Changes struct{ Files int } }
	Files              []string
	Viewport           struct{ Width int }
	Range              struct{ Start, End int }
	Input              struct{ ID, RowKey string }
	State              string
}

func respond(operation string, p payload) obj {
	result := obj{}
	switch operation {
	case "recommendation.test":
		result["show"] = p.Facts.Changes.Files > 0
	case "view.input":
		switch p.Input.ID {
		case "close":
			result["state"] = ""
			result["directory"] = p.Directory
		case "up":
			result["directory"] = path.Dir("/" + p.Directory)[1:]
		case "refresh":
			result["directory"] = p.Directory
		case "select":
			if strings.HasSuffix(p.Input.RowKey, "/") {
				result["directory"] = path.Join(p.Directory, p.Input.RowKey)
			} else {
				result["preview"] = true
			}
			result["state"] = p.Input.RowKey
		}
	case "view.render":
		if p.State != "" && !strings.HasSuffix(p.State, "/") {
			result["view"] = obj{"type": "column", "children": []obj{
				{"type": "button", "label": "Back", "action": "close"},
				{"type": "text", "text": p.State},
				{"type": "code", "text": p.Preview},
			}}
			break
		}
		result["view"] = obj{"type": "column", "children": []obj{
			{"type": "text", "text": "/" + p.Directory},
			{"type": "row", "children": []obj{{"type": "button", "label": "Up", "action": "up"}, {"type": "button", "label": "Refresh", "action": "refresh"}}},
			{"type": "list", "id": "tree", "count": len(p.Files)},
			{"type": "text", "text": strconv.Itoa(len(p.Files)) + " entries"},
		}}
	case "view.range":
		rows := []obj{}
		if p.Range.Start < 0 || p.Range.End < p.Range.Start || p.Range.End > len(p.Files) {
			return obj{"rows": rows}
		}
		for _, n := range p.Files[p.Range.Start:p.Range.End] {
			marker := "  "
			if strings.HasSuffix(n, "/") {
				marker = "+ "
			}
			if n == p.State {
				marker = "> "
			}
			rows = append(rows, obj{"type": "draw", "key": n, "label": n, "height": 1,
				"commands": []obj{{"op": "text", "x": 0, "y": 0, "text": marker + n}},
				"regions":  []obj{{"id": "select", "label": n, "rect": []int{0, 0, p.Viewport.Width, 1}}},
			})
		}
		result["rows"] = rows
	}
	return result
}
