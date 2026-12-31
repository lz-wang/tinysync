package mcp

import (
	"context"
	"encoding/json"
	"strings"

	"tinysync/internal/auth"
	"tinysync/internal/job"
	"tinysync/internal/syncjob"
)

func (s Services) registerJobs(r *registry) {
	add(r, auth.ScopeRead, "list_jobs", "Find jobs by name, kind and enabled status. Returns recent status and next scheduled time.", s.listJobs)
	add(r, auth.ScopeRead, "get_job", "Get one job with its configuration, schedule and latest run.", s.getJob)
	add(r, auth.ScopeWrite, "create_job", "Create a file or OCI job using existing sources or registries. File jobs may create a destination directory. Confirm mirror mode first.", s.createJob)
	add(r, auth.ScopeWrite, "update_job", "Update a job. Omitted fields stay unchanged. Schedule and config each replace the whole object. Confirm mirror changes first.", s.updateJob)
	add(r, auth.ScopeWrite, "delete_job", "Delete a job and its tracking metadata after user confirmation. Synced files remain on disk.", s.deleteJob)
	add(r, auth.ScopeWrite, "start_job", "Start one asynchronous run. For mirror jobs, explain possible deletions and ask the user first. Poll get_run using the returned run_id.", s.startJob)
}

type jobList struct {
	Pagination
	Name    string      `json:"name,omitempty" jsonschema:"Case-insensitive substring."`
	Kind    job.JobKind `json:"kind,omitempty" jsonschema:"file or oci."`
	Enabled *bool       `json:"enabled,omitempty"`
}

func (s Services) listJobs(ctx context.Context, in jobList) (any, error) {
	if err := in.validate(); err != nil {
		return nil, err
	}
	if in.Kind != "" && in.Kind != job.KindFile && in.Kind != job.KindOCI {
		return nil, invalid("Use kind file or oci.")
	}
	list, err := s.Jobs.List(ctx)
	if err != nil {
		return nil, err
	}
	name := strings.ToLower(in.Name)
	rows := []object{}
	total := 0
	for _, j := range list {
		if in.Kind != "" && in.Kind != j.Kind || in.Enabled != nil && *in.Enabled != j.Enabled || !strings.Contains(strings.ToLower(j.Name), name) {
			continue
		}
		total++
		if total <= in.Offset || len(rows) >= in.Limit {
			continue
		}
		item, err := s.jobInfo(ctx, j, false)
		if err != nil {
			return nil, err
		}
		rows = append(rows, item)
	}
	return in.result(rows, total), nil
}

type jobID struct {
	JobID string `json:"job_id"`
}

func (s Services) getJob(ctx context.Context, in jobID) (any, error) {
	j, err := s.Jobs.Get(ctx, in.JobID)
	if err != nil {
		return nil, err
	}
	return s.jobInfo(ctx, j, true)
}

func (s Services) jobInfo(ctx context.Context, j job.Job, details bool) (object, error) {
	status, err := s.Runner.GetStatus(ctx, j.ID)
	if err != nil {
		return nil, err
	}
	item := object{"id": j.ID, "name": j.Name, "kind": j.Kind, "enabled": j.Enabled, "running": status.State == job.RunRunning,
		"last_status": status.State, "last_run_id": status.RunID}
	if next, ok, err := s.Runner.NextRunAt(ctx, j); err != nil {
		return nil, err
	} else if ok {
		item["next_run_at"] = next
	}
	if details {
		item["config"] = j.Config
		item["schedule"] = schedule{Type: j.Type, Value: j.Value, Timezone: j.Timezone}
		item["updated_at"] = j.UpdatedAt
	}
	return item, nil
}

type schedule struct {
	Type     job.ScheduleType `json:"type" jsonschema:"manual, once, interval or cron."`
	Value    string           `json:"value,omitempty" jsonschema:"Omit for manual. Use an RFC3339 time for once, a duration such as 30m for interval, or a five-field cron expression."`
	Timezone string           `json:"timezone,omitempty" jsonschema:"IANA timezone for cron only."`
}

func (in *schedule) domain() *job.Schedule {
	if in == nil {
		return nil
	}
	return &job.Schedule{Type: in.Type, Value: in.Value, Timezone: in.Timezone}
}

type platform struct {
	OS           string `json:"os,omitempty"`
	Architecture string `json:"architecture"`
	Variant      string `json:"variant,omitempty"`
}

type jobConfig struct {
	SourceID   string     `json:"source_id,omitempty" jsonschema:"File jobs require an existing source ID."`
	RemoteRoot string     `json:"remote_root,omitempty" jsonschema:"File source path, usually /."`
	LocalRoot  string     `json:"local_root,omitempty" jsonschema:"File jobs require an absolute destination directory on the server."`
	Mode       string     `json:"mode,omitempty" jsonschema:"copy (default) or mirror. Mirror can delete managed files."`
	Include    []string   `json:"include,omitempty"`
	Exclude    []string   `json:"exclude,omitempty"`
	SrcImages  []string   `json:"src_images,omitempty" jsonschema:"OCI source image references."`
	DstServers []string   `json:"dst_servers,omitempty" jsonschema:"OCI primary registry names."`
	Platforms  []platform `json:"platforms,omitempty" jsonschema:"OCI platforms. Omit for all."`
}

func (c jobConfig) encode(kind job.JobKind, confirmed bool) (json.RawMessage, error) {
	switch kind {
	case job.KindFile:
		if c.SrcImages != nil || c.DstServers != nil || c.Platforms != nil || c.SourceID == "" || c.LocalRoot == "" {
			return nil, invalid("File jobs need source_id and local_root and cannot use OCI fields.")
		}
		if c.Mode == string(syncjob.ModeMirror) && !confirmed {
			return nil, confirmMirror()
		}
		if c.RemoteRoot == "" {
			c.RemoteRoot = "/"
		}
	case job.KindOCI:
		if c.SourceID != "" || c.RemoteRoot != "" || c.LocalRoot != "" || c.Mode != "" || c.Include != nil || c.Exclude != nil || len(c.SrcImages) == 0 || len(c.DstServers) == 0 {
			return nil, invalid("OCI jobs need src_images and dst_servers and cannot use file fields.")
		}
	default:
		return nil, invalid("Use kind file or oci.")
	}
	return json.Marshal(c)
}

func confirmMirror() error {
	return confirm("Mirror can delete managed destination files that no longer exist at the source.")
}

type newJob struct {
	Name     string      `json:"name"`
	Kind     job.JobKind `json:"kind" jsonschema:"file or oci."`
	Enabled  *bool       `json:"enabled,omitempty" jsonschema:"Default true."`
	Schedule *schedule   `json:"schedule,omitempty" jsonschema:"Defaults to manual."`
	Config   jobConfig   `json:"config"`
	Confirm  bool        `json:"confirm,omitempty" jsonschema:"Set only after the user approves mirror deletions."`
}

func (s Services) createJob(ctx context.Context, in newJob) (any, error) {
	raw, err := in.Config.encode(in.Kind, in.Confirm)
	if err != nil {
		return nil, err
	}
	j, err := s.Jobs.Create(ctx, job.CreateInput{Name: in.Name, Kind: in.Kind, Enabled: in.Enabled == nil || *in.Enabled, Schedule: in.Schedule.domain(), Config: raw})
	if err != nil {
		return nil, err
	}
	return object{"job_id": j.ID, "name": j.Name, "kind": j.Kind, "enabled": j.Enabled}, nil
}

type editJob struct {
	JobID    string     `json:"job_id"`
	Name     *string    `json:"name,omitempty"`
	Enabled  *bool      `json:"enabled,omitempty"`
	Schedule *schedule  `json:"schedule,omitempty"`
	Config   *jobConfig `json:"config,omitempty" jsonschema:"Complete replacement for the existing job kind."`
	Confirm  bool       `json:"confirm,omitempty" jsonschema:"Confirm mirror configuration, enabling or scheduling."`
}

func (s Services) updateJob(ctx context.Context, in editJob) (any, error) {
	if in.Name == nil && in.Enabled == nil && in.Schedule == nil && in.Config == nil {
		return nil, invalid("Supply at least one job change.")
	}
	if err := s.Runner.BeginMutation(in.JobID); err != nil {
		return nil, err
	}
	defer s.Runner.EndMutation(in.JobID)
	current, err := s.Jobs.Get(ctx, in.JobID)
	if err != nil {
		return nil, err
	}
	patch := job.UpdateInput{Name: in.Name, Enabled: in.Enabled, Schedule: in.Schedule.domain()}
	if in.Config != nil {
		raw, err := in.Config.encode(current.Kind, in.Confirm)
		if err != nil {
			return nil, err
		}
		patch.Config = &raw
	} else if in.Schedule != nil || in.Enabled != nil && *in.Enabled {
		if err := checkMirror(current, in.Confirm); err != nil {
			return nil, err
		}
	}
	j, err := s.Jobs.Update(ctx, in.JobID, patch)
	if err != nil {
		return nil, err
	}
	return object{"job_id": j.ID, "name": j.Name, "kind": j.Kind, "enabled": j.Enabled}, nil
}

type removeJob struct {
	JobID   string `json:"job_id"`
	Confirm bool   `json:"confirm,omitempty" jsonschema:"Set only after the user approves deletion."`
}

func (s Services) deleteJob(ctx context.Context, in removeJob) (any, error) {
	if !in.Confirm {
		return nil, confirm("Deleting the job removes its definition and tracking metadata but keeps local files.")
	}
	if err := s.Runner.BeginMutation(in.JobID); err != nil {
		return nil, err
	}
	defer s.Runner.EndMutation(in.JobID)
	if err := s.Jobs.Delete(ctx, in.JobID); err != nil {
		return nil, err
	}
	return object{"job_id": in.JobID, "deleted": true}, nil
}

type startInput struct {
	JobID     string   `json:"job_id"`
	SrcImages []string `json:"src_images,omitempty" jsonschema:"Optional nonempty subset of the configured OCI images for this run only."`
	Confirm   bool     `json:"confirm,omitempty" jsonschema:"Set only after the user approves mirror deletions."`
}

func checkMirror(j job.Job, confirmed bool) error {
	if j.Kind != job.KindFile || confirmed {
		return nil
	}
	cfg, err := syncjob.ParseFileConfig(j.Config)
	if err != nil {
		return err
	}
	if cfg.ModeOf() == syncjob.ModeMirror {
		return confirmMirror()
	}
	return nil
}

func (s Services) startJob(ctx context.Context, in startInput) (any, error) {
	// The runner holds the job slot here. Check the actual snapshot, not a stale preflight read.
	id, err := s.Runner.StartWith(ctx, in.JobID, job.StartOptions{ConfigOverride: func(snapshot job.Job) (json.RawMessage, error) {
		if err := checkMirror(snapshot, in.Confirm); err != nil {
			return nil, err
		}
		if in.SrcImages == nil {
			return nil, nil
		}
		if snapshot.Kind != job.KindOCI {
			return nil, invalid("src_images is only available for OCI jobs.")
		}
		return s.OCI.OverrideSrcImages(ctx, snapshot.Config, in.SrcImages)
	}})
	if err != nil {
		return nil, err
	}
	return object{"job_id": in.JobID, "run_id": id, "state": job.RunRunning}, nil
}
