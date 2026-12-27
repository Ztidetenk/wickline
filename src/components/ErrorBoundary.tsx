"use client";
import { Component, type ReactNode } from "react";

interface Props { name: string; children: ReactNode; className?: string }

/** Keeps a crash in one panel from taking down the rest of the terminal. */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err: unknown) { console.error(`${this.props.name} stopped:`, err); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className={`grid place-content-center gap-3 p-6 text-center ${this.props.className ?? "min-w-0 flex-1"}`}>
        <p className="text-muted">{this.props.name} stopped working. The rest of the terminal is still running.</p>
        <button type="button" onClick={() => this.setState({ failed: false })} className="mx-auto h-8 rounded-md border border-edge px-3 font-medium hover:bg-raised">Reload this panel</button>
      </div>
    );
  }
}
