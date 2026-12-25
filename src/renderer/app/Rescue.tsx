import { Component, type ReactNode } from 'react';

/** Without this, an error while drawing would leave the window empty. */
export class Rescue extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="app">
        <header className="titlebar" />
        <main className="stage">
          <div className="scene" role="alert">
            <p className="message">Lucid couldn’t draw this window. A session that was running still is.</p>
            <div className="controls">
              <button className="button primary large" autoFocus onClick={() => this.setState({ failed: false })}>
                Try again
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }
}
