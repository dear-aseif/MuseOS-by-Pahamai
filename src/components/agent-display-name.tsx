import {
  AGENT_DISPLAY_SEPARATOR,
  getAgentDisplayParts,
  type AgentIdentityInput,
} from "@/lib/workspace/agent-display-name";

interface AgentDisplayNameProps {
  agent: AgentIdentityInput;
  /** Kelas untuk bagian " • Agent <Platform>". Bawaannya regular dan warna redup seperti kartu agent. */
  platformClassName?: string;
}

/**
 * Menampilkan nama agent dalam format "Nama • Agent <Platform>" dengan
 * bagian platform memakai font regular dan warna redup.
 */
export function AgentDisplayName({
  agent,
  platformClassName = "font-normal text-[var(--text-muted)] dark:text-[var(--text-secondary)]",
}: AgentDisplayNameProps) {
  const { baseName, platformLabel } = getAgentDisplayParts(agent);
  return (
    <>
      {baseName}
      <span className={platformClassName}>
        {" "}
        {AGENT_DISPLAY_SEPARATOR} {platformLabel}
      </span>
    </>
  );
}
