                              ? "bg-orange-500 text-slate-900 font-semibold shadow"
                              : "text-slate-200"
                          }`}
                        >
                          {serviceLabels[key]}
                        </button>
                      )
                    )}
                  </div>
                </div>

                <form onSubmit={handlePlaceOrder} className="space-y-4">
                  {/* POST */}
                  {serviceType === "post" && (
                    <>
                      <div>
                        <label className="text-sm font-medium">
                          Subreddit (no r/)
                        </label>
                        <input
                          className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 focus:border-orange-400"
                          placeholder="AskReddit"
                          value={postSubreddit}
                          onChange={(e) => setPostSubreddit(e.target.value)}
                        />
                      </div>

                      <div>
                        <label className="text-sm font-medium">
                          Post Title
                        </label>
                        <input
                          className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 focus:border-orange-400"
                          value={postTitle}
                          onChange={(e) => setPostTitle(e.target.value)}
                        />
                      </div>

                      <div>
                        <label className="text-sm font-medium">
                          Post Body
                        </label>
                        <textarea
                          rows={5}
                          className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 focus:border-orange-400"
                          value={postBody}
                          onChange={(e) => setPostBody(e.target.value)}
                        ></textarea>
                      </div>

                      <div>
                        <label className="text-sm font-medium">
                          Flair (optional)
                        </label>
                        <input
                          className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 focus:border-orange-400"
                          value={postFlair}
                          onChange={(e) => setPostFlair(e.target.value)}
                        />
                      </div>
                    </>
                  )}

                  {/* COMMENTS */}
                  {serviceType === "comment" && (
                    <>
                      <div>
                        <label className="text-sm font-medium">
                          Reddit Post Link
                        </label>
                        <input
                          className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 focus:border-rose-400"
                          placeholder="https://reddit.com/r/..."
                          value={commentPostLink}
                          onChange={(e) => setCommentPostLink(e.target.value)}
                        />
                      </div>

                      <div>
                        <label className="text-sm font-medium">
                          Comment Lines (one per line)
                        </label>
                        <textarea
                          rows={5}
                          className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 focus:border-rose-400"
                          value={commentText}
                          onChange={(e) => setCommentText(e.target.value)}
                        ></textarea>
                      </div>
                    </>
                  )}

                  {/* REDDIT POST REMOVAL */}
                  {serviceType === "post_removal" && (
                    <div>
                      <label className="text-sm font-medium">
                        Reddit Post Link to Remove
                      </label>
                      <input
                        type="url"
                        required
                        className="mt-1 w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 focus:border-orange-400"
                        placeholder="https://www.reddit.com/r/.../comments/..."
                        value={postRemovalLink}
                        onChange={(e) => setPostRemovalLink(e.target.value)}
                      />
                      <p className="text-xs text-slate-400 mt-2">
                        One Reddit post per order. $800 flat rate. Full refund
                        if unsuccessful.
                      </p>
                    </div>
                  )}

                  <div className="rounded-xl bg-slate-950 border border-slate-700 p-4 space-y-3">
                    <div className="flex justify-between items-center">
                      <div className="text-sm">
                        <div>
                          Service:{" "}
                          <span className="font-semibold">
                            {serviceLabels[serviceType]}
                          </span>
                        </div>
                        <div>
                          Quantity:{" "}
                          <span className="font-semibold">
                            {quantity || 0}
                          </span>
                        </div>
                        <div>
                          Cost:{" "}
                          <span className="font-semibold text-orange-300">
                            ${cost.toFixed(2)}
                          </span>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={loadingOrder || insufficient}
                        className={`px-6 py-2 rounded-full font-semibold transition ${
                          insufficient
                            ? "bg-slate-700 text-slate-400 cursor-not-allowed"
                            : "bg-gradient-to-r from-orange-400 via-orange-500 to-red-500 text-slate-900 shadow hover:brightness-110 active:scale-95"
                        }`}
                      >
                        {insufficient
                          ? "Insufficient Funds"
                          : loadingOrder
                          ? "Placing..."
                          : "Place Order"}
                      </button>
                    </div>

                    {serviceType === "post_removal" ? (
                      <div className="mt-1 px-3 py-3 rounded-lg bg-emerald-950 border border-emerald-500/70 text-[11px] text-emerald-100 font-medium space-y-1">
                        <div className="uppercase tracking-wide font-semibold">
                          Full Refund Guarantee
                        </div>
                        <p>
                          Reddit Post Removal costs $800 per post. If we are
