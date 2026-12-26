import { FloorId, HouseDesign, Room, RoomType } from '../types/house';

export interface Place {
  floor: FloorId;
  room: string;
}

/** Big enough to stand in: shafts and shallow cupboards are not. */
export function canVisit(type: RoomType, w: number, d: number): boolean {
  if (type === 'open') return false;
  return Math.min(w, d) > (type === 'storage' || type === 'dress' ? 4 : 2.4);
}

/** "BED (MASTER)" on the drawing reads as "Bed (master)" in the interface. */
export const roomName = (r: Room) => r.name.charAt(0).toUpperCase() + r.name.slice(1).toLowerCase();

const RANK: RoomType[] = ['porch', 'living', 'guest', 'kitchen', 'bedroom', 'bath', 'dress', 'storage', 'stairs', 'terrace', 'rooftop', 'open'];

/** The order someone would be shown round: in at the porch, through the rooms, then upstairs. */
export function tour(design: HouseDesign): Array<Place & { name: string }> {
  return (['ground', 'first', 'third'] as FloorId[]).flatMap((floor) =>
    design.floors[floor].rooms
      .filter((r) => canVisit(r.type, r.w, r.h))
      .sort((a, b) => RANK.indexOf(a.type) - RANK.indexOf(b.type) || b.y - a.y)
      .map((r) => ({ floor, room: r.id, name: roomName(r) }))
  );
}

/** Where to start on a floor: its living room, or failing that the largest room. */
export function mainRoom(design: HouseDesign, floor: FloorId): Place | null {
  const rooms = design.floors[floor].rooms.filter((r) => canVisit(r.type, r.w, r.h));
  const best = (rs: Room[]) => [...rs].sort((a, b) => b.w * b.h - a.w * a.h)[0];
  const r = best(rooms.filter((q) => q.type === 'living')) ?? best(rooms.filter((q) => q.type === 'bedroom')) ?? best(rooms);
  return r ? { floor, room: r.id } : null;
}
