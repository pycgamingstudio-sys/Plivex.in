import { PageShell } from "./ui/workspace"

// AppLayout already supplies a main landmark for existing pages.
export default function WorkspaceSectionShell(props) {
  return <PageShell as="section" {...props} />
}
