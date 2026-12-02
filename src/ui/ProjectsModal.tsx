import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { MAX_PROJECT_NAME, useProjects } from '../persist/projects';
import {
  CheckIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  EditIcon,
  PlusIcon,
  ProjectsIcon,
  TrashIcon,
  UploadIcon,
} from './icons';
import {
  createNewProjectAction,
  deleteProjectAction,
  duplicateProjectAction,
  importProjectFileAction,
  renameProjectAction,
  saveProjectFileAction,
  switchProjectAction,
} from './projectActions';
import { useUi } from './uiStore';
import './projects.css';

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatObjectCount(count: number): string {
  return count === 1 ? '1 object' : `${count} objects`;
}

export function ProjectsModal() {
  const open = useUi((s) => s.projectsModalOpen);
  const setProjectsModalOpen = useUi((s) => s.setProjectsModalOpen);
  const projects = useProjects((s) => s.projects);
  const activeId = useProjects((s) => s.activeId);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setRenamingId(null);
      setConfirmDeleteId(null);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (renamingId) {
          setRenamingId(null);
        } else if (confirmDeleteId) {
          setConfirmDeleteId(null);
        } else {
          setProjectsModalOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, renamingId, confirmDeleteId, setProjectsModalOpen]);

  useEffect(() => {
    if (renamingId) {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }
  }, [renamingId]);

  if (!open) return null;

  const runBusy = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  const handleOpenFilePicker = () => {
    setConfirmDeleteId(null);
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void runBusy(() => importProjectFileAction(file));
  };

  const startRename = (id: string, currentName: string) => {
    setConfirmDeleteId(null);
    setRenamingId(id);
    setRenameDraft(currentName);
  };

  const submitRename = (e: FormEvent, id: string) => {
    e.preventDefault();
    const next = renameDraft.trim();
    setRenamingId(null);
    if (next.length > 0) {
      void runBusy(() => renameProjectAction(id, next));
    }
  };

  return (
    <div
      className="projects-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) {
          setProjectsModalOpen(false);
        }
      }}
    >
      <div
        className="projects-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="projects-modal-title"
        data-testid="projects-modal"
      >
        <header className="projects-header">
          <div className="projects-title-row">
            <h2 id="projects-modal-title" className="projects-title">
              Projects
            </h2>
            <span className="projects-count">{projects.length}</span>
          </div>
          <button
            type="button"
            className="projects-close-btn"
            aria-label="Close projects"
            data-testid="projects-modal-close"
            disabled={busy}
            onClick={() => setProjectsModalOpen(false)}
          >
            <CloseIcon />
          </button>
        </header>

        <div className="projects-toolbar">
          <button
            type="button"
            className="projects-btn projects-btn-primary"
            data-testid="btn-new-project"
            disabled={busy}
            onClick={() => {
              setConfirmDeleteId(null);
              void runBusy(() => createNewProjectAction());
            }}
          >
            <PlusIcon />
            <span>New Scene</span>
          </button>
          <button
            type="button"
            className="projects-btn projects-btn-secondary"
            data-testid="btn-import-project"
            disabled={busy}
            onClick={handleOpenFilePicker}
          >
            <UploadIcon />
            <span>Open .ripplepose</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".ripplepose,application/zip,application/octet-stream"
            className="projects-file-input"
            data-testid="input-import-project"
            onChange={handleFileChange}
          />
        </div>

        <div className="projects-body">
          <div className="projects-grid">
            {projects.map((project) => {
              const isActive = project.id === activeId;
              const isRenaming = renamingId === project.id;
              const isConfirmingDelete = confirmDeleteId === project.id;

              return (
                <article
                  key={project.id}
                  className="project-card"
                  data-active={isActive ? 'true' : undefined}
                  data-testid={`project-card-${project.id}`}
                >
                  <button
                    type="button"
                    className="project-thumb-btn"
                    data-testid={`project-open-${project.id}`}
                    disabled={busy}
                    onClick={() => {
                      setConfirmDeleteId(null);
                      void runBusy(() => switchProjectAction(project.id));
                    }}
                  >
                    {project.thumbnail ? (
                      <img
                        src={project.thumbnail}
                        alt={`${project.name} preview`}
                        className="project-thumb-img"
                      />
                    ) : (
                      <div className="project-thumb-placeholder" aria-hidden="true">
                        <ProjectsIcon />
                      </div>
                    )}
                    {isActive && <span className="project-current-badge">Current</span>}
                  </button>

                  <div className="project-card-info">
                    {isRenaming ? (
                      <form
                        className="project-rename-form"
                        onSubmit={(e) => submitRename(e, project.id)}
                      >
                        <input
                          ref={renameInputRef}
                          type="text"
                          className="project-rename-input"
                          maxLength={MAX_PROJECT_NAME}
                          value={renameDraft}
                          aria-label="Project name"
                          data-testid={`project-rename-input-${project.id}`}
                          onChange={(e) => setRenameDraft(e.target.value)}
                        />
                        <button
                          type="submit"
                          className="project-icon-btn project-icon-btn-accent"
                          aria-label="Save name"
                          data-testid={`project-rename-save-${project.id}`}
                        >
                          <CheckIcon />
                        </button>
                        <button
                          type="button"
                          className="project-icon-btn"
                          aria-label="Cancel rename"
                          onClick={() => setRenamingId(null)}
                        >
                          <CloseIcon />
                        </button>
                      </form>
                    ) : (
                      <div className="project-card-name" title={project.name}>
                        {project.name}
                      </div>
                    )}

                    <div className="project-card-meta">
                      {formatObjectCount(project.objectCount)} · {formatRelativeTime(project.updatedAt)}
                    </div>
                  </div>

                  <div className="project-card-actions">
                    {isConfirmingDelete ? (
                      <div className="project-delete-confirm-row">
                        <button
                          type="button"
                          className="projects-btn projects-btn-danger"
                          data-testid={`project-delete-confirm-${project.id}`}
                          disabled={busy}
                          onClick={() => {
                            setConfirmDeleteId(null);
                            void runBusy(() => deleteProjectAction(project.id));
                          }}
                        >
                          Confirm Delete
                        </button>
                        <button
                          type="button"
                          className="projects-btn projects-btn-ghost"
                          disabled={busy}
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="project-icon-btn"
                          title="Rename"
                          aria-label={`Rename ${project.name}`}
                          data-testid={`project-rename-${project.id}`}
                          disabled={busy}
                          onClick={() => startRename(project.id, project.name)}
                        >
                          <EditIcon />
                        </button>
                        <button
                          type="button"
                          className="project-icon-btn"
                          title="Duplicate"
                          aria-label={`Duplicate ${project.name}`}
                          data-testid={`project-duplicate-${project.id}`}
                          disabled={busy}
                          onClick={() => {
                            setConfirmDeleteId(null);
                            void runBusy(() => duplicateProjectAction(project.id));
                          }}
                        >
                          <CopyIcon />
                        </button>
                        <button
                          type="button"
                          className="project-icon-btn"
                          title="Save .ripplepose"
                          aria-label={`Save ${project.name} as .ripplepose`}
                          data-testid={`project-export-${project.id}`}
                          disabled={busy}
                          onClick={() => {
                            setConfirmDeleteId(null);
                            void runBusy(() => saveProjectFileAction(project.id));
                          }}
                        >
                          <DownloadIcon />
                        </button>
                        <button
                          type="button"
                          className="project-icon-btn project-icon-btn-danger"
                          title="Delete"
                          aria-label={`Delete ${project.name}`}
                          data-testid={`project-delete-${project.id}`}
                          disabled={busy}
                          onClick={() => {
                            setRenamingId(null);
                            setConfirmDeleteId(project.id);
                          }}
                        >
                          <TrashIcon />
                        </button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
