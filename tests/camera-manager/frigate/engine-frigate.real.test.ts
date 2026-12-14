import { beforeAll, describe, expect, it, vi } from 'vitest';

import { RecordingSegmentsCache } from '../../../src/camera-manager/cache';
import { FrigateCameraManagerEngine } from '../../../src/camera-manager/frigate/engine-frigate';
import type {
  NativeFrigateEventQuery,
  NativeFrigateReviewQuery,
} from '../../../src/camera-manager/frigate/requests';
import type { FrigateReview } from '../../../src/camera-manager/frigate/types';
import {
  CameraManagerRequestCache,
  QueryType,
  type ReviewQuery,
} from '../../../src/camera-manager/types';
import { QuerySource } from '../../../src/query-source';
import { createCameraConfig } from '../../config/test-utils';
import { EntityRegistryManagerMock } from '../../ha/registry/entity/mock';
import { createHASS, createHASSManager } from '../../test-utils';
import { createStore } from '../test-utils';

// Runs only against a real Frigate, given by FRIGATE_URL (its internal,
// unauthenticated port): see scripts/frigate-real-test.sh.
const FRIGATE_URL = process.env.FRIGATE_URL;

// The card's requests, as the Home Assistant Frigate integration (v5.16.0,
// custom_components/frigate/api.py) sends them to Frigate: without bypassing
// the cache of Frigate's nginx.
vi.mock('../../../src/camera-manager/frigate/requests', async (importOriginal) => {
  const original = await importOriginal<object>();
  const { frigateEventsSchema, frigateReviewsSchema } = await import(
    '../../../src/camera-manager/frigate/types'
  );
  const get = async (
    path: string,
    params: Record<string, string[] | string | number | boolean | undefined>,
  ): Promise<unknown> => {
    const url = new URL(path, process.env.FRIGATE_URL);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) {
        url.searchParams.set(
          key,
          Array.isArray(value)
            ? value.join(',')
            : typeof value === 'boolean'
              ? String(Number(value))
              : String(value),
        );
      }
    }
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`${url}: ${response.status}`);
    }
    return await response.json();
  };
  return {
    ...original,
    getEvents: vi.fn(async (_hass: unknown, params?: NativeFrigateEventQuery) =>
      frigateEventsSchema.parse(
        await get('/api/events', {
          cameras: params?.cameras,
          labels: params?.labels,
          sub_labels: params?.sub_labels,
          zones: params?.zones,
          after: params?.after,
          before: params?.before,
          limit: params?.limit,
          has_clip: params?.has_clip,
          has_snapshot: params?.has_snapshot,
          include_thumbnails: 0,
          favorites: params?.favorites,
          sort: params?.sort,
        }),
      ),
    ),
    getReviews: vi.fn(async (_hass: unknown, params: NativeFrigateReviewQuery) =>
      frigateReviewsSchema.parse(
        await get('/api/review', {
          cameras: params.cameras,
          labels: params.labels,
          zones: params.zones,
          severity: params.severity,
          after: params.after,
          before: params.before,
          limit: params.limit,
          reviewed: params.reviewed,
          sort: params.sort,
        }),
      ),
    ),
  };
});

// Requests made as the blueprint does them (with X-Cache-Bypass for reads).
const frigate = async (method: 'GET' | 'POST', path: string, body?: unknown) => {
  const response = await fetch(new URL(path, FRIGATE_URL), {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Cache-Bypass': '1' },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  return { status: response.status, json: await response.json().catch(() => null) };
};

const waitFor = async <T>(
  get: () => Promise<T | null>,
  timeoutSeconds: number,
): Promise<T> => {
  const deadline = Date.now() + timeoutSeconds * 1000;
  while (Date.now() < deadline) {
    const value = await get();
    if (value !== null) {
      return value;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Timed out after ${timeoutSeconds} s`);
};

// The blueprint's `frigate_api_sub_label` command:
// {"subLabel": "false_positive"} to mark an object, {"subLabel": ""} to clear.
const setSubLabel = async (eventID: string, subLabel: string): Promise<void> => {
  const { status } = await frigate('POST', `/api/events/${eventID}/sub_label`, {
    subLabel,
  });
  expect(status).toBe(200);
  await waitFor(async () => {
    const { json } = await frigate('GET', `/api/events/${eventID}`);
    return (json?.sub_label ?? '') === subLabel ? true : null;
  }, 15);
};

const CAMERAS = ['front', 'garden', 'yard'];

const getReviewIDs = async (
  query?: Partial<ReviewQuery>,
  excluded: string[] = ['false_positive'],
): Promise<string[]> => {
  const engine = new FrigateCameraManagerEngine(
    new EntityRegistryManagerMock(),
    createHASSManager(),
    new RecordingSegmentsCache(),
    new CameraManagerRequestCache(),
  );
  const store = createStore(
    CAMERAS.map((camera) => ({
      cameraID: camera,
      config: createCameraConfig({
        frigate: {
          camera_name: camera,
          client_id: 'frigate',
          exclude_sub_labels: excluded,
        },
      }),
    })),
  );
  const results = await engine.getReviews(
    createHASS(),
    store,
    {
      type: QueryType.Review,
      source: QuerySource.Camera,
      cameraIDs: new Set(CAMERAS),
      ...query,
    },
    { allowCached: false },
  );
  return [...(results?.values() ?? [])].flatMap((result) =>
    'reviews' in result ? (result.reviews as FrigateReview[]).map((r) => r.id) : [],
  );
};

describe.skipIf(!FRIGATE_URL)(
  'Frigate reviews with sub labels excluded, on a real Frigate',
  () => {
    // One review per camera: three people marked on `front`, a person marked
    // and a car on `garden`, a person on `yard`.
    const objects = {
      front: ['person', 'person', 'person'],
      garden: ['person', 'car'],
      yard: ['person'],
    };
    const events: Record<string, string[]> = {};
    const reviews: Record<string, string> = {};

    beforeAll(async () => {
      for (const [camera, labels] of Object.entries(objects)) {
        events[camera] = [];
        for (const label of labels) {
          const { status, json } = await frigate(
            'POST',
            `/api/events/${camera}/${label}/create`,
            { duration: 1, include_recording: false },
          );
          expect(status).toBe(200);
          events[camera].push(json.event_id);
        }
      }
      for (const [camera, ids] of Object.entries(events)) {
        const reviewIDs = await Promise.all(
          ids.map((id) =>
            waitFor(async () => {
              const { status, json } = await frigate('GET', `/api/review/event/${id}`);
              return status === 200 ? (json.id as string) : null;
            }, 30),
          ),
        );
        // Frigate groups the objects of a camera in a single review.
        expect(new Set(reviewIDs).size).toBe(1);
        reviews[camera] = reviewIDs[0];
      }

      await Promise.all(
        [...events.front, events.garden[0]].map((id) =>
          setSubLabel(id, 'false_positive'),
        ),
      );
    }, 120_000);

    it('should show every review without sub labels to exclude', async () => {
      expect((await getReviewIDs(undefined, [])).sort()).toEqual(
        Object.values(reviews).sort(),
      );
    });

    it('should leave out the review whose objects are all marked', async () => {
      expect((await getReviewIDs()).sort()).toEqual(
        [reviews.garden, reviews.yard].sort(),
      );
    });

    it('should match the labels of the query on the objects that are not marked', async () => {
      expect(await getReviewIDs({ what: new Set(['person']) })).toEqual([reviews.yard]);
      expect(await getReviewIDs({ what: new Set(['car']) })).toEqual([reviews.garden]);
    });

    it('should show a review again once its mark is cleared', async () => {
      await setSubLabel(events.front[0], '');

      // Frigate's nginx answers the card's requests from its cache for 5 s.
      await waitFor(
        async () => ((await getReviewIDs()).includes(reviews.front) ? true : null),
        15,
      );
    }, 30_000);
  },
);
