"use client";

import { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { GITHUB_CONFIG } from "@/shared/constants/config";
import Modal from "./Modal";

export default function ChangelogModal({ isOpen, onClose }) {
  const [html, setHtml] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isOpen || html) return;
    let active = true;
    Promise.all([
      fetch(GITHUB_CONFIG.changelogUrl).then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      }),
      import("marked"),
    ])
      .then(([md, { marked }]) => {
        if (!active) return;
        marked.setOptions({ gfm: true, breaks: true });
        setError("");
        setHtml(marked.parse(md));
      })
      .catch((err) => {
        if (active) setError(err.message || "Failed to load");
      });
    return () => { active = false; };
  }, [isOpen, html]);

  const loading = isOpen && !html && !error;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Change Log" size="3xl" showTrafficLights={false}>
      {loading && (
        <div className="flex items-center justify-center py-10 text-text-muted">
          <span className="material-symbols-outlined animate-spin mr-2">progress_activity</span>
          Loading...
        </div>
      )}
      {error && (
        <div className="text-red-500 py-4">Failed to load changelog: {error}</div>
      )}
      {!loading && !error && html && (
        <div
          className="changelog-body text-text-main"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )}
    </Modal>
  );
}

ChangelogModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
};
