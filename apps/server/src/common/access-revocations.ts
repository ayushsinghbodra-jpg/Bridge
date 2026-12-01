/** Single-process invalidation bus; await listeners before acknowledging removal. */
class AccessRevocations {
  private listeners = new Set<(serverId: string, userId?: string) => Promise<void>>();

  subscribe(listener: (serverId: string, userId?: string) => Promise<void>): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  async revoke(serverId: string, userId?: string): Promise<void> {
    await Promise.all([...this.listeners].map((listener) => listener(serverId, userId)));
  }
}

export const accessRevocations = new AccessRevocations();

export const conversationRevocations = new AccessRevocations();
