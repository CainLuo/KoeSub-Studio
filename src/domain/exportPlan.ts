import type { ExportFormat, LineEnding, SubtitleCue } from "@/domain/types";
import type { SrtVariant } from "@/domain/srt";
import { buildPlainText, buildSrt, fileStem, subtitleFileName } from "@/domain/srt";
import { buildAss } from "@/domain/ass";
import { buildExportReport, exportReportFileName } from "@/domain/exportReport";

/** One project's cues, ready to be written to one or more files. */
export interface ExportProject {
  projectId: string;
  title: string;
  cues: SubtitleCue[];
}

export interface ExportPlanOptions {
  format: ExportFormat;
  variant: SrtVariant;
  bom: boolean;
  lineEnding: LineEnding;
  /** User-supplied prefix, e.g. `EP01`; empty keeps the bare name. */
  prefix: string;
  includeReport: boolean;
}

/** One file the dialog will write, with the exact bytes it holds. */
export interface PlannedExportFile {
  fileName: string;
  contents: string;
  projectId: string;
}

/**
 * Turns the chosen format into the exact file list.
 *
 * A single project uses the bare name (`japanese_chinese.srt`); several projects
 * gain their own title as a stem (`夜明けのオフィス 第4話.japanese_chinese.srt`)
 * so one directory can hold the whole batch. The user prefix is prepended to
 * either form. Nothing is written here.
 */
export function planExportFiles(
  projects: ExportProject[],
  options: ExportPlanOptions,
): PlannedExportFile[] {
  const batch = projects.length > 1;
  const files: PlannedExportFile[] = [];

  for (const project of projects) {
    const prefix = [options.prefix.trim(), batch ? fileStem(project.title) : ""]
      .filter(Boolean)
      .join(".");
    const contents =
      options.format === "txt"
        ? buildPlainText(project.cues, options.lineEnding)
        : options.format === "ass"
          ? buildAss(project.cues, options.variant, {
              bom: options.bom,
              lineEnding: options.lineEnding,
            })
          : buildSrt(project.cues, options.variant, options.bom, options.lineEnding);

    files.push({
      fileName: subtitleFileName(options.variant, prefix, options.format),
      contents,
      projectId: project.projectId,
    });

    if (options.includeReport) {
      files.push({
        fileName: exportReportFileName(prefix),
        contents: buildExportReport({
          projectTitle: project.title,
          cues: project.cues,
          lineEnding: options.lineEnding,
        }),
        projectId: project.projectId,
      });
    }
  }

  return files;
}

/**
 * Names that would collide in one directory. The backend refuses a duplicate
 * batch outright, so the dialog must catch it before asking the user to confirm
 * an overwrite.
 */
export function duplicateFileNames(files: PlannedExportFile[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const file of files) {
    const key = file.fileName.toLowerCase();
    if (seen.has(key)) duplicates.add(file.fileName);
    seen.add(key);
  }
  return [...duplicates];
}
