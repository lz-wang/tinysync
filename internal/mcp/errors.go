package mcp

import (
	"encoding/json"
	"errors"
	"io/fs"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"tinysync/internal/browser"
	"tinysync/internal/job"
	"tinysync/internal/oci"
	"tinysync/internal/share"
	"tinysync/internal/source"
	"tinysync/internal/syncjob"
)

type toolError struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

func (e *toolError) Error() string { return e.Message }

func problem(code, message string) *toolError { return &toolError{Code: code, Message: message} }

func invalid(message string) *toolError { return problem("INVALID_ARGUMENT", message) }

func confirm(message string) *toolError {
	return problem("CONFIRMATION_REQUIRED", message+" Ask the user before retrying with confirm=true.")
}

func failure(err error) *mcp.CallToolResult {
	e := classify(err)
	content, _ := json.Marshal(e)
	return &mcp.CallToolResult{IsError: true, StructuredContent: e, Content: []mcp.Content{&mcp.TextContent{Text: string(content)}}}
}

// Keep raw storage, filesystem and upstream errors out of the model context.
func classify(err error) *toolError {
	var e *toolError
	switch {
	case errors.As(err, &e):
		return e
	case errors.Is(err, job.ErrNotFound), errors.Is(err, job.ErrRunUnknown), errors.Is(err, share.ErrNotFound), errors.Is(err, source.ErrNotFound), errors.Is(err, browser.ErrNotFound), errors.Is(err, fs.ErrNotExist):
		return problem("NOT_FOUND", "The requested resource does not exist.")
	case errors.Is(err, job.ErrRunActive):
		return problem("JOB_ALREADY_RUNNING", "The job is running. Check get_job before retrying.")
	case errors.Is(err, job.ErrJobDisabled):
		return problem("JOB_DISABLED", "Enable the job before starting it.")
	case errors.Is(err, syncjob.ErrSourceDisabled):
		return problem("SOURCE_DISABLED", "The source is disabled.")
	case errors.Is(err, job.ErrRunNotActive):
		return problem("RUN_FINISHED", "The run has finished.")
	case errors.Is(err, syncjob.ErrRootOverlap):
		return problem("CONFLICT", "The destination overlaps another job or the data directory.")
	case errors.Is(err, job.ErrJobMutating), errors.Is(err, job.ErrConcurrencyLimit):
		return problem("CONFLICT", "The job is changing or the concurrency limit was reached.")
	case errors.Is(err, job.ErrConflict), errors.Is(err, share.ErrConflict):
		return problem("CONFLICT", "A job name or share slug is already in use.")
	case errors.Is(err, source.ErrInvalid), errors.Is(err, job.ErrInvalid), errors.Is(err, job.ErrKindUnsupported), errors.Is(err, oci.ErrRegistryInvalid):
		return invalid("Check the parameters, paths and referenced configuration.")
	case errors.Is(err, browser.ErrRemote):
		return problem("REMOTE_ERROR", "Cannot access the source.")
	default:
		return problem("INTERNAL_ERROR", "TinySync could not complete the operation.")
	}
}
