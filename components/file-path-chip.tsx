import React, { Fragment } from "react";
import {
	File,
	FileArchive,
	FileAudio,
	FileCode,
	FileImage,
	FileSpreadsheet,
	FileText,
	FileVideo,
	Folder,
} from "lucide-react";
import { filePathLabel, hasRtl, isDirectoryReference, mathRuns, parseComposerTokens } from "@/src/core";
import { CitationChip } from "./citation-chip";

function fileIcon(label: string) {
	const extension = label.split(".").at(-1)?.toLowerCase();
	if (/^(png|jpe?g|gif|webp|svg|bmp|tiff?|avif|heic)$/.test(extension ?? "")) return FileImage;
	if (/^(mp3|wav|ogg|flac|m4a|aac)$/.test(extension ?? "")) return FileAudio;
	if (/^(mp4|mov|webm|mkv|avi)$/.test(extension ?? "")) return FileVideo;
	if (/^(zip|gz|tar|bz2|xz|7z|rar)$/.test(extension ?? "")) return FileArchive;
	if (/^(csv|tsv|xlsx?|ods)$/.test(extension ?? "")) return FileSpreadsheet;
	if (/^(js|jsx|ts|tsx|py|rb|rs|go|c|cpp|h|java|json|html|css|sh|yaml|yml)$/.test(extension ?? "")) return FileCode;
	if (/^(pdf|txt|md|mdx|rtf|docx?|odt|tex|epub)$/.test(extension ?? "")) return FileText;
	return File;
}

export interface FilePathChipProps {
	path: string;
	/** Editors can make the chip atomic; transcript renderers can omit this. */
	contentEditable?: false;
	className?: string;
}

/** Pure presentation: no links, open actions, HTML injection or path probing. */
export function FilePathChip({ path, contentEditable, className }: FilePathChipProps) {
	const label = filePathLabel(path);
	const Icon = isDirectoryReference(path) ? Folder : fileIcon(label);
	return (
		<span
			role="img"
			aria-label={path}
			title={path}
			contentEditable={contentEditable}
			className={`inline-flex max-w-full items-center gap-1 rounded border bg-muted/50 px-1.5 py-0.5 align-middle text-sm${className ? ` ${className}` : ""}`}
		>
			<Icon aria-hidden="true" className="size-3.5 shrink-0" />
			<span className="min-w-0 truncate">{label}</span>
		</span>
	);
}

/** Bare math inside right-to-left learner text ("נקבל 5 - 3 = 2") renders
 *  as left-to-right isolates so its pieces keep their order (owner,
 *  2026-12-02; src/core/bidi.ts). The text itself is unchanged. */
function IsolatedMath({ text }: { text: string }) {
	const runs = mathRuns(text);
	if (runs.length === 0) return text;
	const out: React.ReactNode[] = [];
	let at = 0;
	for (const { start, end } of runs) {
		if (start > at) out.push(text.slice(at, start));
		out.push(<span key={start} dir="ltr" className="lh-math-run">{text.slice(start, end)}</span>);
		at = end;
	}
	if (at < text.length) out.push(text.slice(at));
	return out;
}

/** Ordinary learner text stays ordinary text; only quoted paths and tutor
 *  citations become chips. */
export function PathText({ text }: { text: string }) {
	const rtl = hasRtl(text);
	return (
		<>
			{parseComposerTokens(text).map((part) => (
				<Fragment key={part.start}>
					{part.kind === "path" ? <FilePathChip path={part.path} />
						: part.kind === "citation" ? <CitationChip citation={part.citation} variant="transcript" />
						: rtl ? <IsolatedMath text={part.text} />
						: part.text}
				</Fragment>
			))}
		</>
	);
}
