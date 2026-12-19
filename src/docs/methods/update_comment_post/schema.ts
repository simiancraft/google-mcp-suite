import { CommentReceipt } from '../../entities/CommentReceipt.js';
import { PostTarget, PostText } from '../../entities/ThreadTarget.js';

export const schema = {
  input: PostTarget.safeExtend({
    content: PostText.min(1).describe('Replacement plain text, up to 2048 UTF-8 bytes.'),
  }),
  output: CommentReceipt,
};
