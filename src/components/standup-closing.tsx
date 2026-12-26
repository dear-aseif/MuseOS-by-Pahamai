"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { AgentDisplayName } from "@/components/agent-display-name";
import type { StandupAgentView } from "@/lib/standup";
import {
  buildStandupSummaryTaskPlans,
  STANDUP_SUMMARY_DECISION_MAX_LENGTH,
  STANDUP_SUMMARY_PROJECT_CODE,
  STANDUP_SUMMARY_TASK_MAX_LENGTH,
} from "@/lib/standup-summary";

interface StandupProjectOption {
  id: string;
  code: string;
  name: string;
  status: string;
  member_agent_ids: string[];
}

type DeliveryState = {
  status: "sending" | "sent" | "error";
  taskId: string | null;
  error: string | null;
};

export function StandupClosing({ agents }: { agents: StandupAgentView[] }) {
  const agentsRef = useRef(agents);
  useEffect(() => {
    agentsRef.current = agents;
  }, [agents]);
  const [decision, setDecision] = useState("");
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const [projects, setProjects] = useState<StandupProjectOption[]>([]);
  const [projectId, setProjectId] = useState("");
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectError, setProjectError] = useState<string | null>(null);
  const [deliveries, setDeliveries] = useState<Record<string, DeliveryState>>({});
  const deliveriesRef = useRef<Record<string, DeliveryState>>({});
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function loadProjects() {
      try {
        const response = await fetch("/api/projects", { cache: "no-store" });
        const payload = (await response.json().catch(() => ({}))) as {
          projects?: StandupProjectOption[];
          error?: string;
        };
        if (!response.ok || !Array.isArray(payload.projects)) {
          throw new Error(payload.error ?? "Daftar proyek belum dapat dimuat.");
        }
        if (!active) return;
        const activeProjects = payload.projects.filter(
          (project) => project.status !== "archived"
        );
        setProjects(activeProjects);
        setProjectId((current) => {
          if (current) return current;
          return (
            activeProjects.find(
              (project) =>
                project.code === STANDUP_SUMMARY_PROJECT_CODE &&
                agentsRef.current.every((agent) =>
                  project.member_agent_ids.includes(agent.id)
                )
            )?.id ?? ""
          );
        });
        setProjectError(null);
      } catch (error) {
        if (!active) return;
        setProjectError(
          error instanceof Error
            ? error.message
            : "Daftar proyek belum dapat dimuat. Muat ulang halaman untuk mencoba lagi."
        );
      } finally {
        if (active) setProjectsLoading(false);
      }
    }
    void loadProjects();
    return () => {
      active = false;
    };
  }, []);

  function updateDelivery(agentId: string, delivery: DeliveryState) {
    deliveriesRef.current = {
      ...deliveriesRef.current,
      [agentId]: delivery,
    };
    setDeliveries(deliveriesRef.current);
  }

  const eligibleProjects = projects.filter((project) =>
    agents.every((agent) => project.member_agent_ids.includes(agent.id))
  );
  const selectedProject = projects.find((project) => project.id === projectId);
  const canUseSelectedProject = Boolean(
    selectedProject &&
      agents.every((agent) => selectedProject.member_agent_ids.includes(agent.id))
  );
  const plans = buildStandupSummaryTaskPlans({ agents, decision, assignments });
  const sentCount = agents.filter(
    (agent) => deliveries[agent.id]?.status === "sent"
  ).length;
  const hasSent = sentCount > 0;
  const allSent = agents.length > 0 && sentCount === agents.length;

  async function sendSummary(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      sendingRef.current ||
      projectsLoading ||
      !projectId ||
      !canUseSelectedProject ||
      !decision.trim() ||
      agents.length === 0 ||
      allSent
    ) {
      return;
    }

    sendingRef.current = true;
    setSending(true);
    setFormError(null);
    let failedCount = 0;

    for (const plan of plans) {
      if (deliveriesRef.current[plan.agentId]?.status === "sent") continue;
      updateDelivery(plan.agentId, {
        status: "sending",
        taskId: null,
        error: null,
      });
      try {
        const response = await fetch(
          `/api/projects/${encodeURIComponent(projectId)}/tasks`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              title: plan.title,
              description: plan.description,
              agentId: plan.agentId,
              priority: "medium",
            }),
          }
        );
        const payload = (await response.json().catch(() => ({}))) as {
          task?: { id?: string };
          error?: string;
        };
        if (!response.ok || !payload.task?.id) {
          throw new Error(payload.error ?? "Hasil belum dapat dikirim ke inbox.");
        }
        updateDelivery(plan.agentId, {
          status: "sent",
          taskId: payload.task.id,
          error: null,
        });
      } catch (error) {
        failedCount += 1;
        updateDelivery(plan.agentId, {
          status: "error",
          taskId: null,
          error:
            error instanceof Error
              ? error.message
              : "Hasil belum dapat dikirim ke inbox.",
        });
      }
    }

    if (failedCount > 0) {
      setFormError(
        "Sebagian hasil belum terkirim. Periksa status per agent, lalu coba lagi."
      );
    }
    sendingRef.current = false;
    setSending(false);
  }

  return (
    <section
      className="border-t border-slate-800 px-4 py-4 sm:px-5"
      aria-labelledby="standup-closing-title"
      data-testid="standup-closing"
    >
      <div>
        <h3 id="standup-closing-title" className="text-sm font-semibold text-white">
          Penutup standup
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-slate-400">
          Tulis keputusan dan tugas setiap agent. Hasil dikirim ke inbox semua agent,
          termasuk yang sedang offline.
        </p>
      </div>

      <form className="mt-4 grid gap-4 lg:grid-cols-2" onSubmit={sendSummary}>
        <div className="space-y-4">
          <div>
            <label htmlFor="standup-summary-project" className="block text-xs font-medium text-slate-300">
              Proyek tujuan
            </label>
            <select
              id="standup-summary-project"
              value={projectId}
              onChange={(event) => setProjectId(event.target.value)}
              disabled={projectsLoading || sending || hasSent || eligibleProjects.length === 0}
              className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm text-white disabled:opacity-60"
              data-testid="standup-summary-project"
            >
              <option value="">
                {projectsLoading ? "Memuat proyek..." : "Pilih proyek aktif"}
              </option>
              {eligibleProjects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name} ({project.code})
                </option>
              ))}
            </select>
            {projectError ? (
              <p className="mt-2 text-xs text-amber-200" role="alert" data-testid="standup-summary-project-error">
                {projectError}
              </p>
            ) : null}
            {!projectsLoading && !projectError && projects.length === 0 ? (
              <p className="mt-2 text-xs text-amber-200">
                Belum ada proyek aktif untuk mengirim ringkasan.
              </p>
            ) : null}
            {!projectsLoading && !projectError && projects.length > 0 && eligibleProjects.length === 0 ? (
              <p className="mt-2 text-xs text-amber-200" data-testid="standup-summary-project-ineligible">
                Tidak ada proyek aktif dengan seluruh peserta sebagai anggota. Tambahkan semua agent ke satu proyek agar hasil dapat masuk ke inbox.
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="standup-summary-decision" className="block text-xs font-medium text-slate-300">
              Keputusan Owner
            </label>
            <textarea
              id="standup-summary-decision"
              value={decision}
              onChange={(event) => setDecision(event.target.value)}
              disabled={sending || hasSent}
              rows={6}
              maxLength={STANDUP_SUMMARY_DECISION_MAX_LENGTH}
              placeholder="Tulis keputusan akhir standup..."
              className="mt-1.5 w-full resize-y rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-500 outline-none focus:border-slate-500 disabled:opacity-60"
              data-testid="standup-summary-decision"
            />
          </div>

          <div className="space-y-3">
            <p className="text-xs font-medium text-slate-300">Tugas per agent</p>
            {agents.map((agent) => {
              const delivery = deliveries[agent.id];
              return (
                <div key={agent.id} className="rounded-lg border border-slate-800 bg-slate-900 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor={`standup-summary-task-${agent.slug}`} className="text-xs font-semibold text-white">
                      <AgentDisplayName
                        agent={agent}
                        platformClassName="font-normal text-slate-400"
                      />
                    </label>
                    <span
                      className={`text-xs ${
                        delivery?.status === "sent"
                          ? "text-emerald-300"
                          : delivery?.status === "error"
                            ? "text-rose-300"
                            : "text-slate-400"
                      }`}
                      data-testid={`standup-summary-status-${agent.slug}`}
                      data-delivery-status={delivery?.status ?? "idle"}
                      data-task-id={delivery?.taskId ?? ""}
                    >
                      {delivery?.status === "sending"
                        ? "Mengirim..."
                        : delivery?.status === "sent"
                          ? "Terkirim ke inbox"
                          : delivery?.status === "error"
                            ? "Belum terkirim"
                            : "Belum dikirim"}
                    </span>
                  </div>
                  <textarea
                    id={`standup-summary-task-${agent.slug}`}
                    value={assignments[agent.id] ?? ""}
                    onChange={(event) =>
                      setAssignments((current) => ({
                        ...current,
                        [agent.id]: event.target.value,
                      }))
                    }
                    disabled={sending || delivery?.status === "sent"}
                    rows={2}
                    maxLength={STANDUP_SUMMARY_TASK_MAX_LENGTH}
                    placeholder="Kosongkan bila tidak ada tugas baru"
                    className="mt-2 w-full resize-y rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 outline-none focus:border-slate-500 disabled:opacity-60"
                    data-testid={`standup-summary-task-${agent.slug}`}
                  />
                  {delivery?.error ? (
                    <p className="mt-2 text-xs text-rose-300" role="alert">
                      {delivery.error}
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col rounded-xl border border-slate-800 bg-slate-900 p-4">
          <h4 className="text-xs font-semibold text-white">Pratinjau ringkasan</h4>
          <div className="mt-3 flex-1 rounded-lg bg-slate-950 p-3 text-sm leading-relaxed" data-testid="standup-summary-preview">
            <p className="whitespace-pre-wrap break-words text-slate-200">
              {decision.trim() || "Keputusan Owner belum diisi."}
            </p>
            <ul className="mt-3 space-y-2">
              {plans.map((plan) => (
                <li key={plan.agentId} className="break-words text-slate-300">
                  <span className="font-semibold text-white">{plan.agentName}:</span>{" "}
                  {assignments[plan.agentId]?.trim() || "Tidak ada tugas baru."}
                </li>
              ))}
            </ul>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-slate-400">
            Setiap agent menerima keputusan lengkap, tugasnya, dan daftar tugas tim melalui tugas proyek yang masuk ke inbox.
          </p>
          <button
            type="submit"
            disabled={
              sending ||
              projectsLoading ||
              !projectId ||
              !canUseSelectedProject ||
              !decision.trim() ||
              agents.length === 0 ||
              allSent
            }
            className="mt-4 min-h-11 rounded-lg bg-white px-4 text-sm font-semibold text-slate-950 hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-45"
            data-testid="standup-summary-send"
          >
            {sending
              ? "Mengirim hasil..."
              : allSent
                ? "Semua hasil terkirim"
                : hasSent
                  ? "Kirim ulang yang belum terkirim"
                  : "Kirim hasil ke inbox"}
          </button>
          <div className="mt-3 min-h-5 text-xs" role="status" data-testid="standup-summary-result">
            {formError ? <p className="text-rose-300">{formError}</p> : null}
            {!formError && allSent ? (
              <p className="text-emerald-300">Ringkasan terkirim ke inbox semua agent.</p>
            ) : null}
            {!formError && hasSent && !allSent ? (
              <p className="text-slate-300">{sentCount} dari {agents.length} agent sudah menerima hasil.</p>
            ) : null}
          </div>
        </div>
      </form>
    </section>
  );
}
