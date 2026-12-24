import type {
  FirestoreDataConverter,
  QueryDocumentSnapshot,
} from 'firebase-admin/firestore';
import type { Artwork } from './types.js';

export const artworkConverter: FirestoreDataConverter<Artwork> = {
  toFirestore(artwork) {
    const data: Partial<Artwork> = { ...(artwork as Artwork) };
    delete data.id;
    return data;
  },

  fromFirestore(snapshot: QueryDocumentSnapshot): Artwork {
    const data = snapshot.data();
    return {
      id: snapshot.id,
      status: data.status,
      prompt: data.prompt,
      style: data.style,
      avatarId: data.avatarId ?? null,
      price: data.price,
      reservedOn: data.reservedOn,
      failure: data.failure ?? null,
      media: data.media ?? null,
      aiGenerated: true,
      generators: data.generators,
      reported: data.reported === true,
      createdAt: data.createdAt.toDate(),
      updatedAt: data.updatedAt.toDate(),
    };
  },
};
