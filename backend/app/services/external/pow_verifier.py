"""
ResumeIQ — Proof-of-Work Verifier (External HTTP verification only)
Validates technical claims by cross-referencing public developer handles (GitHub, Codeforces, LeetCode).
Status is "verified" ONLY on HTTP 200 with matching identity payload; otherwise "unverified" + reason.
"""

import re
import logging
import datetime
from typing import Dict, Any, List, Optional
import httpx

logger = logging.getLogger("resumeiq.external.pow_verifier")

GITHUB_URL_REGEX = re.compile(
    r"(?:https?://)?(?:www\.)?github\.com/([a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38})/?",
    re.IGNORECASE,
)
CODEFORCES_URL_REGEX = re.compile(
    r"(?:https?://)?(?:www\.)?codeforces\.com/profile/([a-zA-Z0-9_.-]{3,24})/?",
    re.IGNORECASE,
)
LEETCODE_URL_REGEX = re.compile(
    r"(?:https?://)?(?:www\.)?leetcode\.com/(?:u/)?([a-zA-Z0-9_-]{3,30})/?",
    re.IGNORECASE,
)

IGNORED_GITHUB_HANDLES = {
    "features", "topics", "collections", "trending", "explore",
    "about", "pricing", "security", "customer-stories",
}


def extract_handles(text: str) -> Dict[str, Optional[str]]:
    """Extract developer profile handles from resume text."""
    github_handle = None
    for match in GITHUB_URL_REGEX.finditer(text):
        candidate = match.group(1).strip()
        if candidate.lower() not in IGNORED_GITHUB_HANDLES:
            github_handle = candidate
            break

    cf_match = CODEFORCES_URL_REGEX.search(text)
    cf_handle = cf_match.group(1).strip() if cf_match else None

    lc_match = LEETCODE_URL_REGEX.search(text)
    lc_handle = lc_match.group(1).strip() if lc_match else None

    return {
        "github": github_handle,
        "codeforces": cf_handle,
        "leetcode": lc_handle,
    }


def verify_github_handle(username: str) -> Dict[str, Any]:
    """Verify GitHub profile existence via public API with exact login match."""
    url = f"https://api.github.com/users/{username}"
    headers = {"User-Agent": "ResumeIQ-Verifier/1.0", "Accept": "application/vnd.github.v3+json"}
    try:
        with httpx.Client(timeout=5.0) as client:
            resp = client.get(url, headers=headers)
            if resp.status_code == 200:
                data = resp.json()
                login = data.get("login", "")
                if login.lower() == username.lower():
                    return {
                        "platform": "GitHub",
                        "handle": login,
                        "status": "verified",
                        "verified": True,
                        "url": f"https://github.com/{login}",
                        "publicRepos": data.get("public_repos", 0),
                        "followers": data.get("followers", 0),
                        "createdAt": str(data.get("created_at", ""))[:4],
                        "bio": data.get("bio", ""),
                        "evidence": f"Public GitHub repository handle {login} exists.",
                    }
            return {
                "platform": "GitHub",
                "handle": username,
                "status": "unverified",
                "verified": False,
                "url": f"https://github.com/{username}",
                "reason": f"HTTP response status code {resp.status_code} or handle mismatch",
            }
    except Exception as exc:
        logger.warning(f"GitHub verification network error: {exc}")
        return {
            "platform": "GitHub",
            "handle": username,
            "status": "unverified",
            "verified": False,
            "url": f"https://github.com/{username}",
            "reason": f"Network check failed: {type(exc).__name__}",
        }


def verify_codeforces_handle(username: str) -> Dict[str, Any]:
    """Verify Codeforces profile existence via official API with exact handle match."""
    url = f"https://codeforces.com/api/user.info?handles={username}"
    headers = {"User-Agent": "ResumeIQ-Verifier/1.0"}
    try:
        with httpx.Client(timeout=5.0) as client:
            resp = client.get(url, headers=headers)
            if resp.status_code == 200:
                data = resp.json()
                if data.get("status") == "OK" and data.get("result"):
                    user_info = data["result"][0]
                    cf_handle = user_info.get("handle", "")
                    if cf_handle.lower() == username.lower():
                        rating = user_info.get("rating", 0)
                        max_rating = user_info.get("maxRating", rating)
                        rank = user_info.get("rank", "unrated")
                        return {
                            "platform": "Codeforces",
                            "handle": cf_handle,
                            "status": "verified",
                            "verified": True,
                            "url": f"https://codeforces.com/profile/{cf_handle}",
                            "rating": rating,
                            "maxRating": max_rating,
                            "rank": rank.title() if rank else "Unrated",
                            "evidence": f"Codeforces handle {cf_handle} active (rating: {rating}, rank: {rank}).",
                        }
            return {
                "platform": "Codeforces",
                "handle": username,
                "status": "unverified",
                "verified": False,
                "url": f"https://codeforces.com/profile/{username}",
                "reason": f"Profile response HTTP {resp.status_code} or handle not found",
            }
    except Exception as exc:
        logger.warning(f"Codeforces verification network error: {exc}")
        return {
            "platform": "Codeforces",
            "handle": username,
            "status": "unverified",
            "verified": False,
            "url": f"https://codeforces.com/profile/{username}",
            "reason": f"Network check failed: {type(exc).__name__}",
        }


def verify_leetcode_handle(username: str) -> Dict[str, Any]:
    """Verify LeetCode profile via official GraphQL query endpoint."""
    url = "https://leetcode.com/graphql"
    query = {
        "query": "query getUserProfile($username: String!) { matchedUser(username: $username) { username } }",
        "variables": {"username": username}
    }
    headers = {
        "User-Agent": "ResumeIQ-Verifier/1.0",
        "Content-Type": "application/json",
        "Referer": f"https://leetcode.com/{username}/"
    }
    try:
        with httpx.Client(timeout=5.0) as client:
            resp = client.post(url, json=query, headers=headers)
            if resp.status_code == 200:
                data = resp.json()
                matched_user = (data.get("data") or {}).get("matchedUser")
                if matched_user and matched_user.get("username", "").lower() == username.lower():
                    lc_uname = matched_user["username"]
                    return {
                        "platform": "LeetCode",
                        "handle": lc_uname,
                        "status": "verified",
                        "verified": True,
                        "url": f"https://leetcode.com/u/{lc_uname}",
                        "evidence": f"LeetCode handle {lc_uname} exists.",
                    }
            return {
                "platform": "LeetCode",
                "handle": username,
                "status": "unverified",
                "verified": False,
                "url": f"https://leetcode.com/u/{username}",
                "reason": f"HTTP status code {resp.status_code} or handle not found via GraphQL",
            }
    except Exception as exc:
        logger.warning(f"LeetCode verification network error: {exc}")
        return {
            "platform": "LeetCode",
            "handle": username,
            "status": "unverified",
            "verified": False,
            "url": f"https://leetcode.com/u/{username}",
            "reason": f"Network check failed: {type(exc).__name__}",
        }


def verify_proof_of_work(resume_text: str) -> Dict[str, Any]:
    """
    Scans resume for developer handles and returns verification status based strictly on HTTP API checks.
    """
    handles = extract_handles(resume_text)
    verifications: List[Dict[str, Any]] = []

    if handles.get("github"):
        verifications.append(verify_github_handle(handles["github"]))

    if handles.get("codeforces"):
        verifications.append(verify_codeforces_handle(handles["codeforces"]))

    if handles.get("leetcode"):
        verifications.append(verify_leetcode_handle(handles["leetcode"]))

    verified_count = sum(1 for v in verifications if v.get("status") == "verified")

    return {
        "checkedAt": datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z"),
        "verifiedCount": verified_count,
        "profiles": verifications,
        "summary": f"Scanned {len(verifications)} developer handle(s); {verified_count} verified via public HTTP endpoint.",
    }
