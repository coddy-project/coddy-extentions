package main

import "testing"

func TestVisibleRange(t *testing.T) {
	p := payload{Files: []string{"x/", "notes.txt", "y/"}}
	p.Viewport.Width = 32
	p.Range.Start = 1
	p.Range.End = 2
	rows := respond("view.range", p)["rows"].([]obj)
	if len(rows) != 1 || rows[0]["key"] != "notes.txt" {
		t.Fatal(rows)
	}
	p.Input.ID = "select"
	p.Input.RowKey = "x/"
	if respond("view.input", p)["directory"] != "x" {
		t.Fatal("folder did not open")
	}
	p.Input.RowKey = "notes.txt"
	if respond("view.input", p)["preview"] != true {
		t.Fatal("missing preview")
	}
	p.Range.End = 15
	if rows := respond("view.range", p)["rows"].([]obj); len(rows) != 0 {
		t.Fatal(rows)
	}
}
