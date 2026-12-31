import MarkdownIt from "markdown-it";
import taskLists from "markdown-it-task-lists";

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
});

md.use(taskLists, { enabled: false, label: true });

export function renderMarkdownPreview(source: string): string {
  return md.render(source);
}
