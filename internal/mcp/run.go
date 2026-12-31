package mcp

import (
	"context"
	"errors"
	"strings"
	"time"

	"tinysync/internal/auth"
	"tinysync/internal/job"
)

func (s Services) registerRuns(r *registry) {
	add(r, auth.ScopeRead, "list_runs", "List recent runs, newest first. Filter by job, kind, state or start time.", s.listRuns)
	add(r, auth.ScopeRead, "get_run", "Check the progress, final state and summary of one run.", s.getRun)
	add(r, auth.ScopeRead, "list_run_items", "List recorded changes, conflicts and failures. Unchanged files only appear in aggregate counts.", s.listRunItems)
	add(r, auth.ScopeWrite, "cancel_run", "Request cancellation of an active run. Check get_run for the final state. Completed transfers remain.", s.cancelRun)
}

type runList struct {
	Pagination
	JobID  string       `json:"job_id,omitempty"`
	Kind   job.JobKind  `json:"kind,omitempty" jsonschema:"file or oci."`
	Status job.RunState `json:"status,omitempty" jsonschema:"running, succeeded, failed, skipped or canceled."`
	From   *time.Time   `json:"from,omitempty" jsonschema:"Inclusive RFC3339 lower bound."`
	Until  *time.Time   `json:"until,omitempty" jsonschema:"Exclusive RFC3339 upper bound."`
}

func (s Services) listRuns(ctx context.Context, in runList) (any, error) {
	if err := in.validate(); err != nil {
		return nil, err
	}
	if in.Kind != "" && in.Kind != job.KindFile && in.Kind != job.KindOCI {
		return nil, invalid("Use kind file or oci.")
	}
	switch in.Status {
	case "", job.RunRunning, job.RunFailed, job.RunSucceeded, job.RunSkipped, job.RunCanceled:
	default:
		return nil, invalid("Unknown run status.")
	}
	if in.From != nil && in.Until != nil && !in.From.Before(*in.Until) {
		return nil, invalid("from must precede until.")
	}
	list, total, err := s.Runner.ListRuns(ctx, job.RunFilter{JobID: in.JobID, Kind: in.Kind, Status: in.Status, From: in.From, Until: in.Until, Limit: in.Limit, Offset: in.Offset})
	if err != nil {
		return nil, err
	}
	rows := make([]object, 0, len(list))
	for _, v := range list {
		rows = append(rows, runInfo(v))
	}
	return in.result(rows, total), nil
}

// Upstream errors can contain private URLs and credentials. Return only a known category.
func runError(raw string) string {
	lower := strings.ToLower(raw)
	for _, cause := range []string{"previous run still active", "source is disabled", "permission denied", "no such file", "connection refused", "timeout", "no space left", "unauthorized", "canceled", "not found", "failed to copy"} {
		if strings.Contains(lower, cause) {
			return cause
		}
	}
	return "See TinySync run history for details."
}

func runInfo(v job.RunRecord) object {
	row := object{"run_id": v.ID, "job_id": v.JobID, "kind": v.JobKind, "state": v.State, "trigger": v.Trigger, "started_at": v.StartedAt, "finished_at": v.FinishedAt, "summary": v.Result}
	if v.Error != "" {
		row["error"] = runError(v.Error)
	}
	return row
}

type runID struct {
	RunID string `json:"run_id"`
}

func (s Services) getRun(ctx context.Context, in runID) (any, error) {
	v, err := s.Runner.GetRun(ctx, in.RunID)
	if err != nil {
		return nil, err
	}
	row := runInfo(v)
	if v.State == job.RunRunning {
		if progress, ok := s.Runner.Progress(v.ID); ok {
			row["progress"] = progress
		}
	}
	return row, nil
}

type itemList struct {
	Pagination
	RunID string `json:"run_id"`
}

func (s Services) listRunItems(ctx context.Context, in itemList) (any, error) {
	if err := in.validate(); err != nil {
		return nil, err
	}
	list, total, err := s.Runner.ListRunItems(ctx, in.RunID, in.Limit, in.Offset)
	if err != nil {
		return nil, err
	}
	rows := make([]object, 0, len(list))
	for _, v := range list {
		row := object{"id": v.ID, "target": v.Target, "action": v.Action, "status": v.Status, "bytes": v.Bytes}
		if v.Error != "" {
			row["error"] = runError(v.Error)
		}
		rows = append(rows, row)
	}
	return in.result(rows, total), nil
}

func (s Services) cancelRun(ctx context.Context, in runID) (any, error) {
	err := s.Runner.Cancel(in.RunID)
	if errors.Is(err, job.ErrRunNotActive) {
		if _, lookupErr := s.Runner.GetRun(ctx, in.RunID); lookupErr != nil {
			return nil, lookupErr
		}
	}
	if err != nil {
		return nil, err
	}
	return object{"run_id": in.RunID, "cancel_requested": true}, nil
}
