package diagnostics

type NativeFrame struct {
	ImageUUID string `json:"imageUuid"`
	Offset    *int64 `json:"offset"`
}

// MetricKit summaries are deliberately numeric and cannot contain raw symbols,
// addresses, paths, exception text or any account/device identifier.
type NativeCrash struct {
	Signal        *int          `json:"signal"`
	ExceptionType *int          `json:"exceptionType"`
	Frames        []NativeFrame `json:"frames"`
}

func (r Report) validNativeCrash() bool {
	c := r.NativeCrash
	if r.Platform != "ios" || !r.Fatal || r.ErrorType != "Unknown" || r.Category != "unknown" || r.Screen != "Unknown" ||
		len(r.Frames) != 0 || len(r.Breadcrumbs) != 0 || r.Operation != "" || r.Failure != "" || r.HTTPStatus != 0 ||
		r.ErrorCode != "" || r.SafeMessage != "" || r.ErrorSource != "" || r.Endpoint != "" || r.HTTPMethod != "" || r.RequestID != "" ||
		c.Signal == nil || *c.Signal < 0 || *c.Signal > 127 || c.ExceptionType == nil || *c.ExceptionType < 0 || *c.ExceptionType > 255 ||
		c.Frames == nil || len(c.Frames) > 12 {
		return false
	}
	for _, frame := range c.Frames {
		if !uuid.MatchString(frame.ImageUUID) || frame.Offset == nil || *frame.Offset < 0 || *frame.Offset > 2147483647 {
			return false
		}
	}
	return true
}
