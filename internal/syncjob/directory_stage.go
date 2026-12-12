package syncjob

import (
	"fmt"
	"os"
	"path"
	"path/filepath"
)

// 文件改为目录时先在同一父目录接收子文件，传输全部成功后才允许替换旧文件。
type directoryStage struct {
	dir       string
	rel       string
	completed []transferJob
}

type directoryStages struct {
	parents  map[string]*directoryStage // 旧文件 remote path
	children map[string]*directoryStage // 新文件 relative path
}

func newDirectoryStages() directoryStages {
	return directoryStages{parents: make(map[string]*directoryStage), children: make(map[string]*directoryStage)}
}

func (s directoryStages) cleanup() {
	for _, stage := range s.parents {
		if stage.dir != "" {
			_ = os.RemoveAll(stage.dir)
		}
	}
}

func (s *directoryStage) tree() string { return filepath.Join(s.dir, "tree") }

// install 在同一文件系统内改名。发布失败时把原文件放回，回滚失败则保留现场。
func (s *directoryStage) install(target string, old ManagedFile) error {
	info, err := os.Lstat(target)
	if err != nil {
		return err
	}
	if !old.matchesLocal(info) {
		return fmt.Errorf("managed file changed during directory conversion: %s", target)
	}
	backup := filepath.Join(s.dir, "previous")
	if err := os.Rename(target, backup); err != nil {
		return err
	}
	if err := os.Rename(s.tree(), target); err != nil {
		if restoreErr := os.Rename(backup, target); restoreErr != nil {
			s.dir = ""
			return fmt.Errorf("install directory: %w; original retained at %s: %w", err, backup, restoreErr)
		}
		return fmt.Errorf("install directory %s: %w", target, err)
	}
	return nil
}

func (s directoryStages) prepare(job Job, plan Plan, previous map[string]ManagedFile, conflicts map[string]string) error {
	if len(plan.Deletes) == 0 {
		return nil
	}
	gone := make(map[string]string, len(plan.Deletes))
	for _, remote := range plan.Deletes {
		rel, err := remoteRelPath(job.RemoteRoot, remote)
		if err != nil {
			return err
		}
		gone[rel] = remote
	}
	for _, e := range plan.Downloads {
		if IsPartialName(path.Base(e.relPath)) {
			continue
		}
		for parent := path.Dir(e.relPath); parent != "."; parent = path.Dir(parent) {
			remote, ok := gone[parent]
			if !ok {
				continue
			}
			stage := s.parents[remote]
			if stage == nil {
				target, err := resolveLocalTarget(job.LocalRoot, parent)
				if err != nil {
					return err
				}
				if err := rejectSymlinkComponents(job.LocalRoot, target); err != nil {
					return err
				}
				info, err := os.Lstat(target)
				if os.IsNotExist(err) || (err == nil && info.IsDir()) {
					break
				}
				if err != nil {
					return err
				}
				if !previous[remote].matchesLocal(info) {
					return fmt.Errorf("directory conversion blocked by local file %s", target)
				}
				dir, err := os.MkdirTemp(filepath.Dir(target), ".tinysync-dir-*")
				if err != nil {
					return err
				}
				stage = &directoryStage{dir: dir, rel: parent}
				s.parents[remote] = stage
			}
			s.children[e.relPath] = stage
			delete(conflicts, e.relPath)
			break
		}
	}
	return nil
}
