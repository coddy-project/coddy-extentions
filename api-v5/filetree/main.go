//go:build wasip1

package main

import (
	"encoding/json"
	"unsafe"
)

var request, answer []byte

//go:wasmexport coddy_alloc
func alloc(n uint32) uint32 {
	request = make([]byte, n)
	return uint32(uintptr(unsafe.Pointer(&request[0])))
}

//go:wasmexport coddy_invoke
func invoke(_ uint32, _ uint32) uint64 {
	var r struct {
		Operation string
		Payload   payload
	}
	if json.Unmarshal(request, &r) != nil {
		return 0
	}
	result := respond(r.Operation, r.Payload)
	answer, _ = json.Marshal(result)
	return uint64(uintptr(unsafe.Pointer(&answer[0]))) | uint64(len(answer))<<32
}
func main() {}
