"use client";

import { carried, netWorth } from "@/lib/sim/engine";
import { formatMoney } from "@/lib/sim/money";
import { AgentPortrait } from "./AgentPortrait";
import { useTown } from "./TownProvider";

export function Ledger() {
  const { snapshot, locations, selectedAgentId, selectAgent } = useTown();
  const { state } = snapshot;
  const ranked = state.agents
    .map((agent) => ({ agent, worth: netWorth(agent, state) }))
    .sort((a, b) => b.worth - a.worth);

  return (
    <section aria-labelledby="ledger-heading">
      <h2 id="ledger-heading" className="font-serif text-xl">
        The ten people of the town
      </h2>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-ash">
            <tr className="border-b border-seam [&>th]:py-2 [&>th]:pr-4 [&>th]:font-normal">
              <th scope="col">Name</th>
              <th scope="col" className="hidden sm:table-cell">Where</th>
              <th scope="col" className="hidden text-right md:table-cell">Money</th>
              <th scope="col" className="hidden text-right md:table-cell">Goods</th>
              <th scope="col" className="text-right">Debt</th>
              <th scope="col" className="pr-0! text-right">Net worth</th>
            </tr>
          </thead>
          <tbody>
            {ranked.map(({ agent, worth }) => (
              <tr
                key={agent.id}
                className={`border-b border-seam/60 [&>td]:py-2 [&>td]:pr-4 ${agent.id === selectedAgentId ? "bg-lift" : "hover:bg-slate"}`}
              >
                <td>
                  <button type="button" onClick={() => selectAgent(agent.id)} className="flex items-center gap-2.5 text-left">
                    <AgentPortrait agent={agent} size="md" selected={agent.id === selectedAgentId} />
                    <span>
                      <span className="block leading-tight font-medium">{agent.name}</span>
                      <span className="block text-xs text-ash">
                        {agent.profession}
                        {agent.status === "bankrupt" && <span className="text-rust">, bankrupt</span>}
                      </span>
                    </span>
                  </button>
                </td>
                <td className="hidden sm:table-cell">{locations.get(agent.locationId)?.shortName}</td>
                <td className="hidden text-right font-mono whitespace-nowrap md:table-cell">{formatMoney(agent.pounds)}</td>
                <td className="hidden text-right font-mono md:table-cell">{carried(agent)}</td>
                <td className="text-right font-mono whitespace-nowrap">{agent.debt > 0 ? formatMoney(agent.debt) : "none"}</td>
                <td className={`pr-0! text-right font-mono whitespace-nowrap ${worth < 0 ? "text-rust" : ""}`}>
                  {formatMoney(worth)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
