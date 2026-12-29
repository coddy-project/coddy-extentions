//go:build wasip1

package main

import (
	"encoding/json"
	"slices"
	"strings"
	"unicode"
	"unsafe"
)

//go:wasmimport coddy host_call
func hostCall(ptr, size uint32) uint64

var pins = map[uint32][]byte{}

//go:wasmexport coddy_alloc
func alloc(n uint32) uint32 {
	b := make([]byte, max(n, 1))
	ptr := uint32(uintptr(unsafe.Pointer(&b[0])))
	pins[ptr] = b
	return ptr
}
func pack(v any) uint64 {
	b, _ := json.Marshal(v)
	p := alloc(uint32(len(b)))
	copy(pins[p], b)
	return uint64(p) | uint64(len(b))<<32
}

type obj = map[string]any

type result struct {
	Data struct {
		Value        []string
		Version      string
		OK, Conflict bool
	}
	Error any
}

func tasks(op string, data obj) (result, bool) {
	data["key"], data["scope"] = "view", "session"
	req := pack(obj{"operation": op, "data": data})
	res := hostCall(uint32(req), uint32(req>>32))
	var envelope result
	ok := json.Unmarshal(pins[uint32(res)], &envelope) == nil && envelope.Error == nil
	return envelope, ok
}

//go:wasmexport coddy_invoke
func invoke(ptr, size uint32) uint64 {
	var r struct {
		Payload struct {
			Tool      string
			Arguments struct{ Title string }
		}
	}
	fail := obj{"content": "Cannot update tasks", "is_error": true}
	if json.Unmarshal(pins[ptr][:size], &r) != nil {
		return pack(fail)
	}
	title := strings.TrimSpace(r.Payload.Arguments.Title)
	tool := r.Payload.Tool
	if tool != "human_tasks_list" && tool != "human_tasks_assign" && tool != "human_tasks_withdraw" {
		return pack(fail)
	}
	if tool != "human_tasks_list" && (title == "" || len(title) > 180 || strings.ContainsFunc(title, func(r rune) bool { return unicode.IsControl(r) || unicode.In(r, unicode.Bidi_Control) })) {
		return pack(fail)
	}
	for range 8 {
		snapshot, ok := tasks("kv.get", obj{"versioned": true})
		if !ok {
			return pack(fail)
		}
		list := snapshot.Data.Value
		index := slices.Index(list, title)
		switch {
		case tool == "human_tasks_assign" && index < 0:
			if len(list) >= 5 {
				return pack(fail)
			}
			list = append(list, title)
		case tool == "human_tasks_withdraw" && index >= 0:
			list = slices.Delete(list, index, index+1)
		default:
			return pack(obj{"content": "Open tasks: " + strings.Join(list, ", ")})
		}
		if snapshot.Data.Version == "" {
			return pack(fail)
		}
		write, ok := tasks("kv.put", obj{"value": list, "if_match": snapshot.Data.Version})
		if !ok {
			return pack(fail)
		}
		if write.Data.Conflict {
			continue
		}
		if !write.Data.OK {
			return pack(fail)
		}
		return pack(obj{"content": "Open tasks: " + strings.Join(list, ", ")})
	}
	return pack(fail)
}
func main() {}
