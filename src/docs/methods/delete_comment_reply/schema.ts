import { CommentReceipt } from '../../entities/CommentReceipt.js';
import { PostTarget } from '../../entities/ThreadTarget.js';

export const schema = {
  input: PostTarget,
  output: CommentReceipt,
};
