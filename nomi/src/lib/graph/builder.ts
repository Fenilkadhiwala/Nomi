import { StateGraph, START, END } from "@langchain/langgraph";

import { GraphState } from "./state";

import { supervisorNode } from "./nodes/SupervisorNode";

import { memoryNode } from "./nodes/MemoryNode";

export const builder = new StateGraph(GraphState)

  .addNode("memory", memoryNode)

  .addNode("supervisor", supervisorNode)

  .addEdge(START, "memory")

  .addEdge("memory", "supervisor")

  .addEdge("supervisor", END);
