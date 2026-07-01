const {setGlobalOptions} = require("firebase-functions");
const {onCall, HttpsError} = require("firebase-functions/v2/https");
const {onDocumentUpdated} = require("firebase-functions/v2/firestore");
const {defineSecret} = require("firebase-functions/params");
const logger = require("firebase-functions/logger");
const admin = require("firebase-admin");

admin.initializeApp();

setGlobalOptions({maxInstances: 10});

const ADMIN_CODE = defineSecret("ADMIN_CODE");

/**
 * Callable function used by the unlinked /admin route. The caller must
 * already be signed in (anonymously is fine) and submits a secret code;
 * on success we set an `admin: true` custom claim on their auth user so
 * Firestore/Storage rules can gate on request.auth.token.admin.
 */
exports.checkAdminCode = onCall({secrets: [ADMIN_CODE]}, async (request) => {
  if (!request.auth) {
    throw new HttpsError(
        "unauthenticated", "Must be signed in to submit an admin code.",
    );
  }

  const submittedCode = request.data?.code;
  if (typeof submittedCode !== "string" || submittedCode.length === 0) {
    throw new HttpsError("invalid-argument", "Missing admin code.");
  }

  if (submittedCode !== ADMIN_CODE.value()) {
    throw new HttpsError("permission-denied", "Incorrect admin code.");
  }

  await admin.auth().setCustomUserClaims(request.auth.uid, {admin: true});
  logger.info("Admin claim granted", {uid: request.auth.uid});

  return {ok: true};
});

/**
 * Fires when a /files/{fileId} doc's groupsClaimed reaches 4 (i.e. all 16
 * fragments have been claimed by 4 distinct nodes). Deletes the file's
 * pending fragment blobs from Storage since nodes are now individually
 * responsible for their own claimed fragments/proofs.
 */
exports.onFileFullyClaimed = onDocumentUpdated(
    "files/{fileId}",
    async (event) => {
      const before = event.data.before.data();
      const after = event.data.after.data();

      if (before.groupsClaimed === after.groupsClaimed) return;
      if (after.groupsClaimed !== 4 || after.status === "fully_claimed") return;

      const fileId = event.params.fileId;
      const bucket = admin.storage().bucket();

      await bucket.deleteFiles({prefix: `pending-fragments/${fileId}/`});
      logger.info("Deleted pending fragments after full claim", {fileId});

      await event.data.after.ref.update({
        status: "fully_claimed",
        fullyClaimedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    },
);
