// Only user motion may change the lock. Layout changes and programmatic scroll
// corrections call sync(), even when they happen to leave us near the edge.
export class FollowController {
  following = true;
  #position = 0;

  sync(top) { this.#position = top; }

  scroll(top, maxTop, reversed = false) {
    const limit = Math.max(0, maxTop);
    const position = Math.max(0, Math.min(limit, top));
    const toward = (position - this.#position) * (reversed ? -1 : 1);
    const distance = reversed ? position : limit - position;
    if (toward < 0 && distance > 0) this.following = false;
    if (toward > 0 && distance <= 40) this.following = true;
    this.sync(position);
    return this.following;
  }

  jump() { this.following = true; }
}
