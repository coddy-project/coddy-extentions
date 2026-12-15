//go:build wasip1

package main

import "github.com/EvilFreelancer/coddy-agent/sdk/messenger"

//go:wasmimport coddy host_call
func hostCall(ptr, size uint32) uint64

//go:wasmexport coddy_alloc
func coddyAlloc(size uint32) uint32 { return messenger.Alloc(size) }

//go:wasmexport coddy_invoke
func coddyInvoke(ptr, size uint32) uint64 { return messenger.Invoke(newAdapter, ptr, size) }

//go:wasmexport coddy_cancel
func coddyCancel() { messenger.Cancel() }

func init()                         { messenger.ConfigureHostCall(hostCall) }
func newAdapter() messenger.Adapter { return &commandExampleAdapter{} }
func main()                         {}
