package wire

import (
	"errors"
	"fmt"
	"net/url"
	"strings"
)

var ErrUnavailable = errors.New("attachment unavailable")

// A permanent download error must not stall a polling cursor indefinitely.
func DownloadError(status int) error {
	if status >= 400 && status < 500 && status != 408 && status != 429 {
		return ErrUnavailable
	}
	return fmt.Errorf("attachment download returned HTTP %d", status)
}

func TrustedMediaURL(address, hosts string) bool {
	u, err := url.Parse(address)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Hostname() == "" || (u.Port() != "" && u.Port() != "443") || u.Fragment != "" || strings.Contains(address, "${") || strings.IndexFunc(u.Hostname(), func(r rune) bool { return r > 127 }) >= 0 {
		return false
	}
	for host := range strings.SplitSeq(hosts, ",") {
		if strings.EqualFold(u.Hostname(), strings.TrimSpace(host)) {
			return true
		}
	}
	return false
}
