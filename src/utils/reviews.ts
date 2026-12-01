import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '../config/firebase';

/**
 * Checks whether a user has already reviewed a product, covering both
 * uid-keyed reviews and legacy random-ID reviews created prior to the uid-keyed migration.
 */
export async function hasUserReviewedProduct(productId: string, userId: string): Promise<boolean> {
  const revSnap = await getDoc(doc(db, 'products', productId, 'reviews', userId));
  if (revSnap.exists()) {
    return true;
  }

  const legacyQ = query(
    collection(db, 'products', productId, 'reviews'),
    where('userId', '==', userId),
    limit(1)
  );
  const legacySnap = await getDocs(legacyQ);
  return !legacySnap.empty;
}
