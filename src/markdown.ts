import MarkdownIt from "markdown-it";
import taskLists from "markdown-it-task-lists";

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
});

md.use(taskLists, { enabled: false, label: true });

const mdPreview = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
});

mdPreview.use(taskLists, { enabled: true, label: true });

export function renderMarkdown(source: string): string {
  return md.render(source);
}

export function renderMarkdownPreview(source: string): string {
  return mdPreview.render(source);
}

