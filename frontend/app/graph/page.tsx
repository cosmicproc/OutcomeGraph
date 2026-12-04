"use client";

import { ReactFlowProvider } from "@xyflow/react";
import {
    Group as PanelGroup,
    Panel,
    Separator as PanelResizeHandle,
} from "react-resizable-panels";

import AnalysisSidePanel from "../lib/AnalysisSidePanel";
import { HeaderContent, useAnalysisPanel } from "../lib/layoutUI";
import MainGraph from "../lib/MainGraph";

export default function GraphPage() {
    const { isOpen } = useAnalysisPanel();

    return (
        <ReactFlowProvider>
            <div className="w-screen h-screen overflow-hidden bg-slate-50">
                <PanelGroup orientation="horizontal" id="graph-analysis-group">
                    <Panel
                        id="graph-panel"
                        defaultSize={isOpen ? 70 : 100}
                        minSize={30}
                    >
                        <div className="relative h-full w-full bg-white shadow-sm border-r border-slate-200">
                            <HeaderContent />
                            <MainGraph />
                        </div>
                    </Panel>

                    {isOpen && (
                        <>
                            <PanelResizeHandle
                                id="resize-handle"
                                className="w-2 hover:w-3 bg-transparent transition-all cursor-col-resize relative flex items-center justify-center z-30"
                            >
                                <div className="w-1 h-8 bg-slate-300 rounded-full" />
                            </PanelResizeHandle>
                            <Panel
                                id="analysis-panel"
                                defaultSize={600}
                                minSize={420}
                                maxSize={840}
                            >
                                <div className="h-full p-2 pl-0">
                                    <div className="h-full bg-white rounded-2xl border border-slate-200 overflow-hidden relative z-20">
                                        <AnalysisSidePanel />
                                    </div>
                                </div>
                            </Panel>
                        </>
                    )}
                </PanelGroup>
            </div>
        </ReactFlowProvider>
    );
}
