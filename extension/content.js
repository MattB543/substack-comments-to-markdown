/**
 * Substack Comments to Markdown
 * Content script that adds buttons to copy post and comments as Markdown
 */

(function () {
  'use strict';

  // Prevent double initialization
  if (window.__substackCommentsToMarkdown) return;
  window.__substackCommentsToMarkdown = true;

  // Logger helper (uses shared/logger.js if available)
  const log = (level, ...args) => {
    if (typeof window.extLog === 'function') {
      window.extLog('content', level, ...args);
    } else {
      console[level]('[SubstackMD]', ...args);
    }
  };

  log('log', 'Extension initialized on:', window.location.href);

  // ============================================
  // SELECTORS
  // ============================================
  const SELECTORS = {
    // Post content - more specific selectors for Substack
    postTitle: 'h1.post-title, h1[data-testid="post-title"], article h1.post-title, .post h1, h1[class*="post-title"]',
    postSubtitle: '.subtitle, .post-subtitle, [class*="subtitle"]:not(nav *)',
    postAuthor: '.author-name, [class*="author"] a[href*="/profile/"], a[rel="author"], .byline a[href*="/@"], .pencraft a[href*="/@"]',
    postDate: '.post-date, time[datetime], [class*="post-date"], .pencraft time',
    postBody: '.available-content, .body.markup, .post-content, article .markup, [class*="body"] .markup',

    // Alternative post title location (for insertion)
    postHeader: '.post-header, article header, .single-post-header',

    // Discussion section
    discussionSection: '#discussion',
    commentCountHeader: ['#discussion h4', '.comments-page h4', 'h4[class*="size-20"]'],
  };

  // ============================================
  // UTILITY FUNCTIONS
  // ============================================

  function cleanText(text) {
    return text.replace(/\s+/g, ' ').trim();
  }

  function htmlToMarkdown(element) {
    if (!element) return '';
    let markdown = '';

    element.childNodes.forEach((node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        markdown += node.textContent;
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const tag = node.tagName.toLowerCase();
        switch (tag) {
          case 'p':
            markdown += htmlToMarkdown(node) + '\n\n';
            break;
          case 'br':
            markdown += '\n';
            break;
          case 'strong':
          case 'b':
            markdown += '**' + htmlToMarkdown(node) + '**';
            break;
          case 'em':
          case 'i':
            markdown += '*' + htmlToMarkdown(node) + '*';
            break;
          case 'a':
            const href = node.getAttribute('href');
            const text = htmlToMarkdown(node);
            if (href && !href.startsWith('javascript:')) {
              markdown += '[' + text + '](' + href + ')';
            } else {
              markdown += text;
            }
            break;
          case 'code':
            markdown += '`' + node.textContent + '`';
            break;
          case 'pre':
            markdown += '\n```\n' + node.textContent + '\n```\n';
            break;
          case 'blockquote':
            const quoteText = htmlToMarkdown(node).split('\n').map((line) => '> ' + line).join('\n');
            markdown += '\n' + quoteText + '\n';
            break;
          case 'h1':
            markdown += '\n# ' + htmlToMarkdown(node) + '\n\n';
            break;
          case 'h2':
            markdown += '\n## ' + htmlToMarkdown(node) + '\n\n';
            break;
          case 'h3':
            markdown += '\n### ' + htmlToMarkdown(node) + '\n\n';
            break;
          case 'h4':
            markdown += '\n#### ' + htmlToMarkdown(node) + '\n\n';
            break;
          case 'ul':
          case 'ol':
            node.querySelectorAll(':scope > li').forEach((li, idx) => {
              const prefix = tag === 'ol' ? `${idx + 1}. ` : '- ';
              markdown += prefix + htmlToMarkdown(li) + '\n';
            });
            markdown += '\n';
            break;
          case 'img':
            const alt = node.getAttribute('alt') || '';
            const src = node.getAttribute('src') || '';
            if (src) markdown += `![${alt}](${src})\n`;
            break;
          case 'figure':
            markdown += htmlToMarkdown(node) + '\n';
            break;
          case 'figcaption':
            markdown += '*' + htmlToMarkdown(node) + '*\n';
            break;
          case 'hr':
            markdown += '\n---\n\n';
            break;
          case 'div':
          case 'span':
          case 'section':
            if (!node.classList.contains('show-all-toggle') &&
                !node.classList.contains('subscription-widget') &&
                !node.classList.contains('share-dialog')) {
              markdown += htmlToMarkdown(node);
            }
            break;
          default:
            markdown += htmlToMarkdown(node);
        }
      }
    });

    return markdown;
  }

  function htmlStringToMarkdown(htmlString) {
    if (!htmlString) return '';
    const div = document.createElement('div');
    div.innerHTML = htmlString;
    return htmlToMarkdown(div);
  }

  // ============================================
  // POST EXTRACTION
  // ============================================

  function getPostContent() {
    // Get the actual article title (not the site name in header)
    const titleEl = document.querySelector('article h1, .post h1, h1.post-title, h1[data-testid="post-title"]') ||
                    document.querySelector(SELECTORS.postTitle);
    const subtitleEl = document.querySelector(SELECTORS.postSubtitle);

    // Get author - try multiple approaches
    let authorEl = document.querySelector(SELECTORS.postAuthor);
    if (!authorEl) {
      // Try finding in the byline area
      const byline = document.querySelector('.byline, .post-header .pencraft');
      if (byline) {
        authorEl = byline.querySelector('a[href*="/@"], a[href*="/profile/"]');
      }
    }
    // Fallback: get from meta tag
    let authorName = '';
    if (authorEl) {
      authorName = cleanText(authorEl.textContent);
    } else {
      const metaAuthor = document.querySelector('meta[name="author"], meta[property="article:author"]');
      if (metaAuthor) authorName = metaAuthor.getAttribute('content') || '';
    }

    const dateEl = document.querySelector(SELECTORS.postDate);
    const bodyEl = document.querySelector(SELECTORS.postBody);

    // Get title - prefer article h1 over header
    let title = 'Untitled';
    if (titleEl) {
      title = cleanText(titleEl.textContent);
      // If title is just the publication name, try to get from page title
      if (title === 'Astral Codex Ten' || title.length < 5) {
        const pageTitle = document.title.split(' - ')[0];
        if (pageTitle && pageTitle.length > 5) title = pageTitle;
      }
    }

    return {
      title,
      subtitle: subtitleEl ? cleanText(subtitleEl.textContent) : '',
      author: authorName,
      date: dateEl ? cleanText(dateEl.textContent || dateEl.getAttribute('datetime') || '') : '',
      body: bodyEl ? htmlToMarkdown(bodyEl).trim() : '',
      url: window.location.href.split('?')[0],
    };
  }

  function formatPostMarkdown(post) {
    let markdown = `# ${post.title}\n\n`;
    if (post.subtitle) markdown += `*${post.subtitle}*\n\n`;
    if (post.author) markdown += `**Author:** ${post.author}\n`;
    if (post.date) markdown += `**Date:** ${post.date}\n`;
    markdown += `**Source:** ${post.url}\n\n`;
    markdown += `---\n\n`;
    markdown += post.body;
    return markdown;
  }

  // ============================================
  // API-BASED COMMENT FETCHING
  // ============================================

  function getPostId() {
    const pageHtml = document.documentElement.innerHTML;
    const patterns = [
      /post_preview[%2F\/]+(\d{6,})/i,
      /"post_id"\s*:\s*(\d{6,})/,
      /"postId"\s*:\s*(\d{6,})/,
      /\/post\/(\d{6,})\/comments/,
    ];
    for (const pattern of patterns) {
      const match = pageHtml.match(pattern);
      if (match) {
        log('log', `Found post ID: ${match[1]}`);
        return parseInt(match[1], 10);
      }
    }

    const metaTags = document.querySelectorAll('meta[content*="post_preview"]');
    for (const meta of metaTags) {
      const content = meta.getAttribute('content') || '';
      const match = content.match(/post_preview[%2F\/]+(\d{6,})/i);
      if (match) {
        log('log', `Found post ID via meta: ${match[1]}`);
        return parseInt(match[1], 10);
      }
    }

    log('warn', 'Could not find post ID');
    return null;
  }

  async function fetchCommentsViaApi(postId) {
    const url = new URL(`/api/v1/post/${postId}/comments`, window.location.origin);
    url.searchParams.set('all_comments', 'true');
    url.searchParams.set('sort', 'oldest_first');

    log('log', `Fetching comments from: ${url.toString()}`);
    const response = await fetch(url.toString(), { credentials: 'include' });

    if (!response.ok) {
      throw new Error(`API returned ${response.status}`);
    }
    return response.json();
  }

  function formatApiTimestamp(dateStr) {
    if (!dateStr) return '';
    try {
      return new Date(dateStr).toLocaleString('en-US', {
        year: 'numeric', month: 'short', day: 'numeric',
        hour: 'numeric', minute: '2-digit', hour12: true,
      });
    } catch (e) {
      return dateStr;
    }
  }

  function buildCommentTreeFromApi(apiResponse) {
    let rawComments = apiResponse.comments || apiResponse || [];
    if (!Array.isArray(rawComments)) rawComments = [];

    log('log', `Processing ${rawComments.length} raw comments`);
    if (rawComments.length === 0) return [];

    const hasNestedChildren = rawComments.some(c => c.children && c.children.length > 0);

    if (hasNestedChildren) {
      function processComment(raw, depth = 0) {
        if (!raw || raw.deleted) return null;
        const comment = {
          id: String(raw.id || ''),
          author: raw.name || 'Anonymous',
          timestamp: formatApiTimestamp(raw.date),
          isSubscriber: !!raw.user_bestseller_tier,
          body: cleanText(htmlStringToMarkdown(raw.body || '')).replace(/\n\n+/g, '\n\n'),
          depth,
          replies: [],
        };
        if (raw.children && Array.isArray(raw.children)) {
          for (const child of raw.children) {
            const childComment = processComment(child, depth + 1);
            if (childComment) comment.replies.push(childComment);
          }
        }
        return comment;
      }

      const result = rawComments.map(r => processComment(r, 0)).filter(Boolean);
      log('log', `Built comment tree from nested API response`);
      return result;
    }

    // Flat list fallback
    const commentMap = new Map();
    const topLevel = [];

    for (const raw of rawComments) {
      if (raw.deleted) continue;
      commentMap.set(String(raw.id), {
        id: String(raw.id),
        author: raw.name || 'Anonymous',
        timestamp: formatApiTimestamp(raw.date),
        isSubscriber: !!raw.user_bestseller_tier,
        body: cleanText(htmlStringToMarkdown(raw.body || '')).replace(/\n\n+/g, '\n\n'),
        depth: 0,
        replies: [],
        _ancestorPath: raw.ancestor_path || '',
      });
    }

    for (const [id, comment] of commentMap) {
      const parts = comment._ancestorPath.split('.').filter(Boolean);
      if (parts.length > 1) {
        const parentId = parts[parts.length - 2];
        comment.depth = parts.length - 1;
        const parent = commentMap.get(parentId);
        if (parent) parent.replies.push(comment);
        else topLevel.push(comment);
      } else {
        topLevel.push(comment);
      }
      delete comment._ancestorPath;
    }

    log('log', `Built comment tree from flat API response (${topLevel.length} top-level)`);
    return topLevel;
  }

  function countAllComments(comments) {
    return comments.reduce((sum, c) => sum + 1 + countAllComments(c.replies || []), 0);
  }

  // ============================================
  // MARKDOWN FORMATTING
  // ============================================

  const TREE = {
    branch: '├─',
    last: '└─',
    pipe: '│',
    space: '  ',
  };

  function formatCommentMarkdown(comment, depth = 0, isLast = true, inheritedPrefix = '') {
    let markdown = '';
    const badge = comment.isSubscriber ? ' ★' : '';

    if (depth === 0) {
      markdown += `## ${comment.author}${badge}\n`;
      if (comment.timestamp) markdown += `*${comment.timestamp}*\n`;
      markdown += '\n';
      comment.body.split('\n').filter(l => l.trim()).forEach(l => { markdown += l + '\n'; });
      if (comment.replies?.length > 0) {
        markdown += '\n';
        comment.replies.forEach((reply, idx) => {
          markdown += formatCommentMarkdown(reply, depth + 1, idx === comment.replies.length - 1, '');
        });
      }
    } else {
      const connector = isLast ? TREE.last : TREE.branch;
      const continuation = isLast ? TREE.space : TREE.pipe + ' ';

      markdown += `${inheritedPrefix}${connector} **${comment.author}**${badge}`;
      if (comment.timestamp) markdown += ` *${comment.timestamp}*`;
      markdown += '\n';

      const bodyPrefix = inheritedPrefix + continuation;
      comment.body.split('\n').filter(l => l.trim()).forEach(l => { markdown += `${bodyPrefix}${l}\n`; });

      if (comment.replies?.length > 0) {
        markdown += `${bodyPrefix}\n`;
        comment.replies.forEach((reply, idx) => {
          markdown += formatCommentMarkdown(reply, depth + 1, idx === comment.replies.length - 1, bodyPrefix);
        });
      }
    }

    return markdown;
  }

  function formatAllCommentsMarkdown(comments, post) {
    const totalCount = countAllComments(comments);

    let markdown = `# Comments: ${post.title}\n\n`;
    markdown += `**Source:** ${post.url}\n`;
    markdown += `**Total Comments:** ${totalCount}\n\n`;
    markdown += `---\n\n`;

    comments.forEach((comment, idx) => {
      markdown += formatCommentMarkdown(comment, 0, true, '');
      if (idx < comments.length - 1) markdown += '\n---\n\n';
    });

    return markdown;
  }

  // ============================================
  // UI COMPONENTS
  // ============================================

  function showToast(message, type = 'success') {
    const existing = document.getElementById('substack-md-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'substack-md-toast';
    toast.className = `substack-md-toast substack-md-toast-${type}`;
    toast.textContent = message;
    document.body.appendChild(toast);

    requestAnimationFrame(() => toast.classList.add('substack-md-toast-visible'));

    if (type !== 'info') {
      setTimeout(() => {
        toast.classList.remove('substack-md-toast-visible');
        setTimeout(() => toast.remove(), 300);
      }, 3000);
    }
    return toast;
  }

  function hideToast() {
    const toast = document.getElementById('substack-md-toast');
    if (toast) {
      toast.classList.remove('substack-md-toast-visible');
      setTimeout(() => toast.remove(), 300);
    }
  }

  // Copy icon SVG
  const COPY_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>`;

  function createButton(id, label, handler, className = '') {
    const button = document.createElement('button');
    button.id = id;
    button.className = `substack-md-btn ${className}`.trim();
    button.innerHTML = `${COPY_ICON}<span>${label}</span>`;
    button.addEventListener('click', handler);
    return button;
  }

  // ============================================
  // BUTTON HANDLERS
  // ============================================

  async function handleCopyComments(event) {
    const button = event.currentTarget;
    if (button.disabled) return;
    button.disabled = true;
    button.classList.add('substack-md-loading');

    try {
      showToast('Fetching comments...', 'info');

      const postId = getPostId();
      if (!postId) throw new Error('Could not find post ID');

      const apiResponse = await fetchCommentsViaApi(postId);
      const comments = buildCommentTreeFromApi(apiResponse);

      if (comments.length === 0) {
        hideToast();
        showToast('No comments found', 'warning');
        return;
      }

      const post = getPostContent();
      const markdown = formatAllCommentsMarkdown(comments, post);
      await navigator.clipboard.writeText(markdown);

      const total = countAllComments(comments);
      log('log', `Copied ${total} comments`);
      hideToast();
      showToast(`Copied ${total} comments!`, 'success');

      button.classList.add('substack-md-success');
      setTimeout(() => button.classList.remove('substack-md-success'), 2000);
    } catch (error) {
      log('error', 'Copy comments failed:', error.message);
      hideToast();
      showToast('Failed: ' + error.message, 'error');
    } finally {
      button.disabled = false;
      button.classList.remove('substack-md-loading');
    }
  }

  async function handleCopyPost(event) {
    const button = event.currentTarget;
    if (button.disabled) return;
    button.disabled = true;
    button.classList.add('substack-md-loading');

    try {
      showToast('Copying post...', 'info');

      const post = getPostContent();
      const markdown = formatPostMarkdown(post);
      await navigator.clipboard.writeText(markdown);

      log('log', `Copied post: ${post.title}`);
      hideToast();
      showToast('Copied post!', 'success');

      button.classList.add('substack-md-success');
      setTimeout(() => button.classList.remove('substack-md-success'), 2000);
    } catch (error) {
      log('error', 'Copy post failed:', error.message);
      hideToast();
      showToast('Failed: ' + error.message, 'error');
    } finally {
      button.disabled = false;
      button.classList.remove('substack-md-loading');
    }
  }

  async function handleCopyBoth(event) {
    const button = event.currentTarget;
    if (button.disabled) return;
    button.disabled = true;
    button.classList.add('substack-md-loading');

    try {
      showToast('Copying post & comments...', 'info');

      const post = getPostContent();
      const postMarkdown = formatPostMarkdown(post);

      const postId = getPostId();
      let commentsMarkdown = '';
      let commentCount = 0;

      if (postId) {
        try {
          const apiResponse = await fetchCommentsViaApi(postId);
          const comments = buildCommentTreeFromApi(apiResponse);
          if (comments.length > 0) {
            commentCount = countAllComments(comments);
            commentsMarkdown = '\n\n---\n\n# Comments\n\n' +
              comments.map((c, idx) => {
                let md = formatCommentMarkdown(c, 0, true, '');
                if (idx < comments.length - 1) md += '\n---\n\n';
                return md;
              }).join('');
          }
        } catch (e) {
          log('warn', 'Could not fetch comments:', e.message);
        }
      }

      const markdown = postMarkdown + commentsMarkdown;
      await navigator.clipboard.writeText(markdown);

      log('log', `Copied post + ${commentCount} comments`);
      hideToast();
      showToast(`Copied post + ${commentCount} comments!`, 'success');

      button.classList.add('substack-md-success');
      setTimeout(() => button.classList.remove('substack-md-success'), 2000);
    } catch (error) {
      log('error', 'Copy both failed:', error.message);
      hideToast();
      showToast('Failed: ' + error.message, 'error');
    } finally {
      button.disabled = false;
      button.classList.remove('substack-md-loading');
    }
  }

  // ============================================
  // BUTTON INJECTION
  // ============================================

  function createButtonContainer(location) {
    const container = document.createElement('div');
    container.className = 'substack-md-btn-container';
    container.dataset.location = location;

    container.appendChild(createButton(`substack-md-copy-post-${location}`, 'Post', handleCopyPost));
    container.appendChild(createButton(`substack-md-copy-comments-${location}`, 'Comments', handleCopyComments));
    container.appendChild(createButton(`substack-md-copy-both-${location}`, 'All', handleCopyBoth));

    return container;
  }

  function injectButtonsAtTop() {
    // Check if already injected
    if (document.querySelector('.substack-md-btn-container[data-location="top"]')) return true;

    // Try multiple strategies to find the right insertion point
    const container = createButtonContainer('top');

    // Strategy 1: Find article header with post title
    const articleTitle = document.querySelector('article h1, .post h1, h1.post-title');
    if (articleTitle) {
      // Look for subtitle or date nearby
      let insertAfter = articleTitle;
      const parent = articleTitle.parentElement;
      if (parent) {
        const subtitle = parent.querySelector('.subtitle, [class*="subtitle"]');
        if (subtitle) insertAfter = subtitle;
      }
      insertAfter.parentNode.insertBefore(container, insertAfter.nextSibling);
      log('log', 'Buttons injected at top (strategy 1: after title)');
      return true;
    }

    // Strategy 2: Look for the post meta area (likes/comments/share bar)
    const postEngagement = document.querySelector('.post-ufi, [class*="post-ufi"], .like-button-container');
    if (postEngagement && postEngagement.parentElement) {
      postEngagement.parentElement.insertBefore(container, postEngagement);
      log('log', 'Buttons injected at top (strategy 2: before engagement bar)');
      return true;
    }

    // Strategy 3: Find the main content area
    const mainContent = document.querySelector('.available-content, .body.markup, article .markup');
    if (mainContent && mainContent.parentElement) {
      mainContent.parentElement.insertBefore(container, mainContent);
      log('log', 'Buttons injected at top (strategy 3: before content)');
      return true;
    }

    log('warn', 'Could not find suitable location for top buttons');
    return false;
  }

  function injectButtonsAtComments() {
    const header = document.querySelector(SELECTORS.commentCountHeader[0]) ||
                   document.querySelector(SELECTORS.commentCountHeader[1]) ||
                   document.querySelector(SELECTORS.commentCountHeader[2]);

    if (!header) return false;

    // Check if already injected
    if (document.querySelector('.substack-md-btn-container[data-location="comments"]')) return true;

    const container = createButtonContainer('comments');

    // Create wrapper
    const wrapper = document.createElement('div');
    wrapper.className = 'substack-md-header-wrapper';
    wrapper.appendChild(header.cloneNode(true));
    wrapper.appendChild(container);
    header.parentNode.replaceChild(wrapper, header);

    log('log', 'Buttons injected at comments');
    return true;
  }

  async function injectButtons() {
    // Inject at top immediately
    injectButtonsAtTop();

    // Wait for comments section to load
    const maxWait = 15000;
    const startTime = Date.now();

    const checkComments = () => {
      if (injectButtonsAtComments()) return;
      if (Date.now() - startTime < maxWait) {
        setTimeout(checkComments, 500);
      }
    };
    checkComments();
  }

  // ============================================
  // INITIALIZATION
  // ============================================

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(injectButtons, 500));
  } else {
    setTimeout(injectButtons, 500);
  }

  // Watch for SPA navigation
  let lastUrl = location.href;
  new MutationObserver(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      setTimeout(injectButtons, 1000);
    }
  }).observe(document.body, { childList: true, subtree: true });
})();
