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

func TestEmptyFileAndBack(t *testing.T) {
	var p payload
	p.Input.ID, p.Input.RowKey = "select", "empty.md"
	p.State = respond("view.input", p)["state"].(string)
	children := respond("view.render", p)["view"].(obj)["children"].([]obj)
	if children[2]["type"] != "code" || children[2]["text"] != "" {
		t.Fatal(children)
	}
	p.Input.ID = "close"
	p.State = respond("view.input", p)["state"].(string)
	if respond("view.render", p)["view"].(obj)["children"].([]obj)[2]["type"] != "list" {
		t.Fatal("Back did not restore the listing")
	}
}
