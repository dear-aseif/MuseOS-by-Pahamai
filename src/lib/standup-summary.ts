import type { StandupAgentView } from "@/lib/standup";

export const STANDUP_SUMMARY_DECISION_MAX_LENGTH = 700;
export const STANDUP_SUMMARY_TASK_MAX_LENGTH = 180;
export const STANDUP_SUMMARY_PROJECT_CODE = "PRJ-RUANGS-0B6D";

export interface StandupSummaryTaskPlan {
  agentId: string;
  agentName: string;
  title: string;
  description: string;
}

export function buildStandupSummaryTaskPlans({
  agents,
  decision,
  assignments,
}: {
  agents: Array<Pick<StandupAgentView, "id" | "name">>;
  decision: string;
  assignments: Record<string, string>;
}): StandupSummaryTaskPlan[] {
  const cleanDecision = decision.trim();
  const rows = agents.map((agent) => ({
    ...agent,
    task: assignments[agent.id]?.trim() || "Tidak ada tugas baru.",
  }));
  const allAssignments = rows
    .map((row) => `- ${row.name}: ${row.task}`)
    .join("\n");

  return rows.map((row) => {
    const singleLineTask = row.task === "Tidak ada tugas baru."
      ? ""
      : row.task.replace(/\s+/g, " ");
    const description = [
      "Ringkasan penutup standup",
      "",
      "Keputusan Owner:",
      cleanDecision,
      "",
      `Tugas untuk ${row.name}:`,
      row.task,
      "",
      "Tugas semua agent:",
      allAssignments,
    ].join("\n");
    if (description.length > 2000) {
      throw new Error("Ringkasan terlalu panjang untuk disimpan sebagai tugas.");
    }
    return {
      agentId: row.id,
      agentName: row.name,
      title: singleLineTask
        ? `Standup: ${singleLineTask.slice(0, 180)}`
        : `Ringkasan standup untuk ${row.name}`,
      description,
    };
  });
}
