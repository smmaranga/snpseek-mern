import React, { useState, useEffect, useRef, useMemo } from 'react';
import { FaSearch, FaChevronDown, FaChevronUp } from 'react-icons/fa';
import { searchVarieties, exactSearchVariety, fetchAllVarieties, fetchSuggestions } from '../api';
import './VarietySearch.css';

const QUANT_TRAITS = [
  { field: 'grwt100', label: '100-grain weight (gm)' },
  { field: 'cult_repro', label: 'Culm length (cm)' },
  { field: 'cudi_repro', label: 'Culm diameter (mm)' },
  { field: 'cuno_repro', label: 'Culm number' },
  { field: 'fllt', label: 'Flag leaf length' },
  { field: 'flwd', label: 'Flag leaf width' },
  { field: 'grlt', label: 'Grain length (mm)' },
  { field: 'grwd', label: 'Grain width (mm)' },
  { field: 'hdg_80head', label: 'Days to 80% heading' },
  { field: 'liglt', label: 'Ligule length (mm)' },
  { field: 'llt', label: 'Leaf length (cm)' },
  { field: 'lwd', label: 'Leaf width (cm)' },
  { field: 'plt_post', label: 'Panicle length (cm)' },
  { field: 'pno', label: 'Panicle number' },
  { field: 'sdht', label: 'Seedling height (cm)' },
];

const CAT_TRAITS = [
  { field: 'scent', label: 'Scent' },
  { field: 'awpr_repro', label: 'Awn presence' },
  { field: 'endo', label: 'Endosperm type' },
  { field: 'spkf_v2', label: 'Spikelet fertility' },
  { field: 'lsen_v2', label: 'Leaf senescence' },
  { field: 'pth_v2', label: 'Panicle threshability' },
  { field: 'noco_rev', label: 'Node color' },
  { field: 'ligsh_v2', label: 'Ligule shape' },
];

const PAGE_SIZE = 100;

// --- Autocomplete Input ---
const AutocompleteInput = ({ id, value, onChange, onSelect, onSelectExact, placeholder, className, suggestions }) => {
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const wrapperRef = useRef(null);

  const filtered =
    value.trim().length >= 1
      ? suggestions.filter((s) => s.toLowerCase().includes(value.toLowerCase())).slice(0, 8)
      : [];

  useEffect(() => { setOpen(filtered.length > 0); setActiveIdx(-1); }, [value, filtered.length]);

  useEffect(() => {
    const handler = (e) => { if (wrapperRef.current && !wrapperRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const handleKeyDown = (e) => {
    if (!open) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIdx((i) => Math.min(i + 1, filtered.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIdx((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter' && activeIdx >= 0) {
      e.preventDefault();
      onSelect(filtered[activeIdx]);
      if (onSelectExact) onSelectExact(filtered[activeIdx]);
      setOpen(false);
    } else if (e.key === 'Escape') setOpen(false);
  };

  return (
    <div className="vs-autocomplete-wrapper" ref={wrapperRef}>
      <input id={id} type="text" value={value} onChange={onChange} onKeyDown={handleKeyDown}
        onFocus={() => filtered.length > 0 && setOpen(true)}
        placeholder={placeholder} className={className} autoComplete="off" />
      {open && (
        <ul className="vs-autocomplete-dropdown">
          {filtered.map((s, i) => (
            <li key={`${s}-${i}`}
              className={`vs-autocomplete-item${i === activeIdx ? ' vs-autocomplete-item--active' : ''}`}
              onMouseDown={() => { onSelect(s); if (onSelectExact) onSelectExact(s); setOpen(false); }}
              onMouseEnter={() => setActiveIdx(i)}>
              {s}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

// --- Single trait filter row ---
const TraitFilterRow = ({ traits, type, filters, setFilters, catOptions, rowId, onRemove, isOnly }) => {
  const isFieldId = traits.some(t => t.field === rowId);
  const [selectedField, setSelectedField] = useState(isFieldId ? rowId : '');

  const usedFields = Object.entries(filters)
    .filter(([, v]) => type === 'quant' ? (v.min !== '' || v.max !== '') : v !== '')
    .map(([k]) => k);

  const availableTraits = traits.filter(t => t.field === selectedField || !usedFields.includes(t.field));

  const handleFieldChange = (newField) => {
    if (selectedField && selectedField !== newField) {
      setFilters(prev => ({
        ...prev,
        [selectedField]: type === 'quant' ? { min: '', max: '' } : ''
      }));
    }
    setSelectedField(newField);
  };

  const handleRemoveRow = () => {
    if (selectedField) {
      setFilters(prev => ({
        ...prev,
        [selectedField]: type === 'quant' ? { min: '', max: '' } : ''
      }));
    }
    onRemove(rowId);
  };

  return (
    <div className="vs-trait-filter-row">
      <select className="vs-input vs-trait-filter-row__select" value={selectedField} onChange={(e) => handleFieldChange(e.target.value)}>
        <option value="">— Select trait —</option>
        {availableTraits.map(t => (
          <option key={t.field} value={t.field}>{t.label}</option>
        ))}
      </select>

      {selectedField && (
        type === 'quant' ? (
          <div className="vs-range-inputs vs-trait-filter-row__value">
            <input type="number" step="any" className="vs-input vs-input--range" placeholder="Min"
              value={filters[selectedField]?.min || ''}
              onChange={(e) => setFilters(prev => ({ ...prev, [selectedField]: { ...prev[selectedField], min: e.target.value } }))} />
            <span className="vs-range-sep">–</span>
            <input type="number" step="any" className="vs-input vs-input--range" placeholder="Max"
              value={filters[selectedField]?.max || ''}
              onChange={(e) => setFilters(prev => ({ ...prev, [selectedField]: { ...prev[selectedField], max: e.target.value } }))} />
          </div>
        ) : (
          <select className="vs-input vs-trait-filter-row__value" value={filters[selectedField] || ''}
            onChange={(e) => setFilters(prev => ({ ...prev, [selectedField]: e.target.value }))}>
            <option value="">— Any —</option>
            {(catOptions[selectedField] || []).map(opt => <option key={opt} value={opt}>{opt}</option>)}
          </select>
        )
      )}

      {!isOnly && (
        <button type="button" className="vs-trait-filter-row__remove" onClick={handleRemoveRow} title="Remove">×</button>
      )}
    </div>
  );
};

// --- Trait selector group with + button ---
const TraitSelectorRow = ({ traits, type, filters, setFilters, catOptions, label }) => {
  const getInitialRows = () => {
    const activeFields = traits.filter(t =>
      type === 'quant'
        ? (filters[t.field]?.min !== '' || filters[t.field]?.max !== '')
        : filters[t.field] !== ''
    );
    return activeFields.length > 0
      ? activeFields.map(t => ({ id: t.field }))
      : [{ id: 'empty-1' }];
  };

  const [rows, setRows] = useState(getInitialRows);

  const addRow = () => {
    const usedCount = traits.filter(t =>
      type === 'quant' ? (filters[t.field]?.min !== '' || filters[t.field]?.max !== '') : filters[t.field] !== ''
    ).length;
    if (usedCount < traits.length) {
      setRows(prev => [...prev, { id: Date.now() }]);
    }
  };

  const removeRow = (id) => {
    setRows(prev => prev.filter(r => r.id !== id));
  };

  return (
    <div className="vs-trait-selector">
      {rows.map(row => (
        <TraitFilterRow
          key={row.id}
          rowId={row.id}
          traits={traits}
          type={type}
          filters={filters}
          setFilters={setFilters}
          catOptions={catOptions}
          onRemove={removeRow}
          isOnly={rows.length === 1}
        />
      ))}
      <button type="button" className="vs-trait-add-btn" onClick={addRow}>+ Add {label} trait</button>
    </div>
  );
};

const VarietySearch = () => {
  const [designation, setDesignation] = useState('');
  const [accession, setAccession] = useState('');
  const [subpopulation, setSubpopulation] = useState('');
  const [assayId, setAssayId] = useState('');
  const [country, setCountry] = useState('');

  const [quantFilters, setQuantFilters] = useState(
    Object.fromEntries(QUANT_TRAITS.map((t) => [t.field, { min: '', max: '' }]))
  );
  const [catFilters, setCatFilters] = useState(
    Object.fromEntries(CAT_TRAITS.map((t) => [t.field, '']))
  );
  const [catOptions, setCatOptions] = useState(
    Object.fromEntries(CAT_TRAITS.map((t) => [t.field, []]))
  );

  const [varietyOpen, setVarietyOpen] = useState(true);
  const [phenotypeOpen, setPhenotypeOpen] = useState(false);
  const [passportOpen, setPassportOpen] = useState(false);
  const [myListOpen, setMyListOpen] = useState(false);

  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [tableMode, setTableMode] = useState('default');
  const [error, setError] = useState('');
  const [subpopOptions, setSubpopOptions] = useState([]);
  const [selectedRow, setSelectedRow] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalVarieties, setTotalVarieties] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isDefaultMode, setIsDefaultMode] = useState(true);

  const [designationSuggestions, setDesignationSuggestions] = useState([]);
  const [accessionSuggestions, setAccessionSuggestions] = useState([]);
  const [assayIdSuggestions, setAssayIdSuggestions] = useState([]);
  // ✅ NEW: country suggestions state
  const [countrySuggestions, setCountrySuggestions] = useState([]);

  const normalize = (val) => String(val ?? '').trim().toLowerCase();

  const hasPhenotypeFilters = () =>
    QUANT_TRAITS.some((t) => quantFilters[t.field].min !== '' || quantFilters[t.field].max !== '') ||
    CAT_TRAITS.some((t) => catFilters[t.field] !== '');

  const hasVarietyFilters = () =>
    Boolean(designation.trim() || accession.trim() || subpopulation.trim() || assayId.trim() || country.trim());

  const activePhenotypeCount = () => {
    let n = 0;
    QUANT_TRAITS.forEach((t) => { if (quantFilters[t.field].min !== '' || quantFilters[t.field].max !== '') n++; });
    CAT_TRAITS.forEach((t) => { if (catFilters[t.field] !== '') n++; });
    return n;
  };

  const buildCatOptions = (data) => {
    const safe = Array.isArray(data) ? data : [];
    const opts = {};
    for (const t of CAT_TRAITS) {
      opts[t.field] = [...new Set(safe.map((v) => v[t.field]).filter(Boolean))].sort();
    }
    setCatOptions(opts);
  };

  const renderTraitSummary = (v) => {
    const rows = [];
    for (const t of QUANT_TRAITS) {
      const { min, max } = quantFilters[t.field];
      if ((min !== '' || max !== '') && v[t.field] > 0)
        rows.push(<div key={t.field}><span className="vs-trait-key">{t.label}:</span> {v[t.field]}</div>);
    }
    for (const t of CAT_TRAITS) {
      if (catFilters[t.field] && v[t.field])
        rows.push(<div key={t.field}><span className="vs-trait-key">{t.label}:</span> {v[t.field]}</div>);
    }
    return rows.length > 0 ? <div className="vs-trait-summary">{rows}</div> : <span className="vs-no-trait">—</span>;
  };

  const getDisplayName = (v) => v.name || '—';
  const getIrisId = (v) => v.irisId || '—';
  const getAccession = (v) => v.accession || '—';

  const loadDefaults = async (page = 1) => {
    setLoading(true);
    setIsDefaultMode(true);
    try {
      const data = await fetchAllVarieties({ page, limit: PAGE_SIZE });
      const rows = Array.isArray(data.results) ? data.results : [];
      setResults(rows);
      setTotalVarieties(data.total || rows.length);
      setCurrentPage(data.page || page);
      setTotalPages(data.totalPages || 1);
      setTableMode('default');
      setSubpopOptions([...new Set(rows.map((v) => v.subpopulation).filter(Boolean))].sort());
      setCountrySuggestions([...new Set(rows.map((v) => v.country).filter(Boolean))].sort());
      buildCatOptions(rows);
    } catch (err) {
      console.error('Failed to load varieties:', err);
      setError('Failed to load varieties.');
      setResults([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDefaults(1);
    const loadSuggestions = async () => {
      try {
        const data = await fetchSuggestions();
        setDesignationSuggestions([...new Set(data.map((v) => v.raw_name || v.name).filter(Boolean))].sort());
        setAccessionSuggestions([...new Set(data.map((v) => v.accession).filter(Boolean))].sort());
        setAssayIdSuggestions([...new Set(data.map((v) => v.irisId).filter(Boolean))].sort());
        // ✅ NEW: populate country suggestions from the same fetchSuggestions call
        // setCountrySuggestions([...new Set(data.map((v) => v.country).filter(Boolean))].sort());
      } catch (err) {
        console.error('Failed to load suggestions:', err);
      }
    };
    loadSuggestions();
  }, []);

  const handleExactSelect = async (irisId) => {
      if (!irisId) return;
      setLoading(true);
      setError('');
      setSearched(true);
      setIsDefaultMode(false);
      try {
          // CHANGED: was { query: irisId, exact: true }
          const data = await searchVarieties({ assayId: irisId, exact: true });
          const rows = Array.isArray(data.results) ? data.results : [];
          setResults(rows);
          setTotalVarieties(rows.length);
          setTotalPages(Math.max(1, Math.ceil(rows.length / PAGE_SIZE)));
          setCurrentPage(1);
          setSelectedRow(null);
          setTableMode('variety');
          buildCatOptions(rows);
      } catch (err) {
          console.error(err);
          setError('Search failed.');
      } finally {
          setLoading(false);
      }
  };

  const handleSearch = async (e) => {
    e?.preventDefault();
    setLoading(true);
    setError('');
    setSearched(true);
    setSelectedRow(null);
    setCurrentPage(1);
    setIsDefaultMode(false);

    const hasAnyFilter = hasVarietyFilters() || hasPhenotypeFilters();

    if (!hasAnyFilter) {
      setIsDefaultMode(true);
      await loadDefaults(1);
      setLoading(false);
      return;
    }

    try {
      const data = await searchVarieties({
        designation,
        accession,
        assayId,
        subpopulation,
        country,
        quantFilters,
        catFilters,
      });

      const rows = Array.isArray(data.results) ? data.results : [];
      setResults(rows);
      setTotalVarieties(data.total || rows.length);
      setTotalPages(Math.max(1, Math.ceil((data.total || rows.length) / PAGE_SIZE)));
      buildCatOptions(rows);

      if (hasPhenotypeFilters()) setTableMode('phenotype');
      else if (hasVarietyFilters()) setTableMode('variety');
      else setTableMode('default');

    } catch (err) {
      console.error(err);
      setError('Search failed. Please try again.');
      setResults([]);
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async () => {
    setDesignation(''); setAccession(''); setSubpopulation(''); setAssayId(''); setCountry('');
    setQuantFilters(Object.fromEntries(QUANT_TRAITS.map((t) => [t.field, { min: '', max: '' }])));
    setCatFilters(Object.fromEntries(CAT_TRAITS.map((t) => [t.field, ''])));
    setSearched(false); setError(''); setSelectedRow(null); setCurrentPage(1);
    setIsDefaultMode(true);
    await loadDefaults(1);
  };

  const handlePageChange = async (newPage) => {
    setSelectedRow(null);
    if (isDefaultMode) {
      await loadDefaults(newPage);
    } else {
      setCurrentPage(newPage);
    }
  };

  const displayedResults = useMemo(() => {
    if (isDefaultMode) return results;
    const safeResults = Array.isArray(results) ? results : [];
    const start = (currentPage - 1) * PAGE_SIZE;
    return safeResults.slice(start, start + PAGE_SIZE);
  }, [results, currentPage, isDefaultMode]);

  const showPagination = totalPages > 1;
  const showTraitCol = tableMode === 'phenotype';

  return (
    <div className="page-wrapper">
      <div className="variety-search-container">
        <aside className="vs-form-panel">
          <h2 className="vs-panel-title">Search By Variety</h2>
          <form onSubmit={handleSearch} className="vs-form">

            {/* Variety accordion */}
            <div className="vs-accordion">
              <button type="button" className="vs-accordion__header" onClick={() => setVarietyOpen(!varietyOpen)}>
                <span>Variety</span>
                {varietyOpen ? <FaChevronUp size={11} /> : <FaChevronDown size={11} />}
              </button>
              {varietyOpen && (
                <div className="vs-accordion__body">
                  <div className="vs-field">
                    <label className="vs-label">Variety Set</label>
                    <div className="vs-variety-set"><span>3k</span><FaSearch size={12} className="vs-variety-set__icon" /></div>
                  </div>
                  <div className="vs-field">
                    <label className="vs-label" htmlFor="vs-designation">Designation</label>
                    <AutocompleteInput id="vs-designation" value={designation}
                      onChange={(e) => setDesignation(e.target.value)}
                      onSelect={(v) => setDesignation(v)}
                      placeholder="(ex. loto::gervex 104-c1)" className="vs-input"
                      suggestions={designationSuggestions} />
                  </div>
                  <div className="vs-field">
                    <label className="vs-label" htmlFor="vs-accession">Accession</label>
                    <AutocompleteInput id="vs-accession" value={accession}
                      onChange={(e) => setAccession(e.target.value)}
                      onSelect={(v) => setAccession(v)}
                      placeholder="(ex. IRGC 122151)" className="vs-input"
                      suggestions={accessionSuggestions} />
                  </div>
                  <div className="vs-field">
                    <label className="vs-label" htmlFor="vs-subpop">Subpopulation</label>
                    <select id="vs-subpop" value={subpopulation} onChange={(e) => setSubpopulation(e.target.value)} className="vs-input">
                      <option value="">(ex. trop)</option>
                      {subpopOptions.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                  <div className="vs-field">
                    <label className="vs-label" htmlFor="vs-assay">Assay ID</label>
                    <AutocompleteInput id="vs-assay" value={assayId}
                      onChange={(e) => setAssayId(e.target.value)}
                      onSelect={(v) => setAssayId(v)}
                      onSelectExact={(v) => handleExactSelect(v)}
                      placeholder="(ex. IRIS 313-10000)" className="vs-input"
                      suggestions={assayIdSuggestions} />
                  </div>
                  <div className="vs-field">
                    <label className="vs-label" htmlFor="vs-country">Country</label>
                    {/* ✅ CHANGED: plain <input> → <AutocompleteInput> with countrySuggestions */}
                    <AutocompleteInput id="vs-country" value={country}
                      onChange={(e) => setCountry(e.target.value)}
                      onSelect={(v) => setCountry(v)}
                      placeholder="(ex. Philippines)" className="vs-input"
                      suggestions={countrySuggestions} />
                  </div>
                </div>
              )}
            </div>

            {/* Passport accordion */}
            <div className="vs-accordion">
              <button type="button" className={`vs-accordion__header${passportOpen ? '' : ' vs-accordion__header--collapsed'}`} onClick={() => setPassportOpen(!passportOpen)}>
                <span>Passport</span>
                {passportOpen ? <FaChevronUp size={11} /> : <FaChevronDown size={11} />}
              </button>
              {passportOpen && <div className="vs-accordion__body"><p className="vs-empty-note">Passport filters coming soon.</p></div>}
            </div>

            {/* Phenotype accordion */}
            <div className="vs-accordion">
              <button type="button" className={`vs-accordion__header${phenotypeOpen ? '' : ' vs-accordion__header--collapsed'}`} onClick={() => setPhenotypeOpen(!phenotypeOpen)}>
                <span>
                  Phenotype
                  {activePhenotypeCount() > 0 && <span className="vs-filter-badge">{activePhenotypeCount()}</span>}
                </span>
                {phenotypeOpen ? <FaChevronUp size={11} /> : <FaChevronDown size={11} />}
              </button>
              {phenotypeOpen && (
                <div className="vs-accordion__body">
                  <p className="vs-trait-section-label">Quantitative Traits</p>
                  <TraitSelectorRow
                    traits={QUANT_TRAITS}
                    type="quant"
                    filters={quantFilters}
                    setFilters={setQuantFilters}
                    catOptions={catOptions}
                    label="quantitative"
                  />

                  <p className="vs-trait-section-label vs-trait-section-label--cat">Categorical Traits</p>
                  <TraitSelectorRow
                    traits={CAT_TRAITS}
                    type="cat"
                    filters={catFilters}
                    setFilters={setCatFilters}
                    catOptions={catOptions}
                    label="categorical"
                  />

                  {hasPhenotypeFilters() && (
                    <button type="button" className="vs-clear-traits-btn" onClick={() => {
                      setQuantFilters(Object.fromEntries(QUANT_TRAITS.map((t) => [t.field, { min: '', max: '' }])));
                      setCatFilters(Object.fromEntries(CAT_TRAITS.map((t) => [t.field, ''])));
                    }}>Clear trait filters</button>
                  )}
                </div>
              )}
            </div>

            {/* My List accordion */}
            <div className="vs-accordion">
              <button type="button" className={`vs-accordion__header${myListOpen ? '' : ' vs-accordion__header--collapsed'}`} onClick={() => setMyListOpen(!myListOpen)}>
                <span>My List</span>
                {myListOpen ? <FaChevronUp size={11} /> : <FaChevronDown size={11} />}
              </button>
              {myListOpen && (
                <div className="vs-accordion__body">
                  <div className="vs-field">
                    <label className="vs-label">My Variety List</label>
                    <select className="vs-input"><option value="">(return only varieties in my list)</option></select>
                  </div>
                </div>
              )}
            </div>

            <div className="vs-actions">
              <button type="submit" className="primary-btn" disabled={loading}>
                {loading ? <><span className="spinner"></span> Searching...</> : 'Search'}
              </button>
              <button type="button" className="secondary-btn" onClick={handleReset} disabled={loading}>Reset</button>
            </div>
          </form>
        </aside>

        <main className="vs-results-panel">
          <div className="vs-results-header">
            <h3>{loading ? 'Loading...' : `${totalVarieties} Variet${totalVarieties !== 1 ? 'ies' : 'y'} Found`}</h3>
          </div>
          {error && <div className="error-message">{error}</div>}
          {loading ? (
            <div className="loading-indicator"><span className="spinner"></span> Loading results...</div>
          ) : results.length > 0 ? (
            <>
              <div className="results-table-container">
                <table className="results-table vs-table">
                  <thead>
                    <tr>
                      <th>NAME</th><th>IRIS ID</th><th>ACCESSION</th><th>SUBPOPULATION</th><th>COUNTRY</th>
                      {showTraitCol && <th>MATCHED TRAITS</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {displayedResults.map((v, i) => (
                      <tr key={v._id || `row-${i}`}
                        className={`variety-row${selectedRow === i ? ' variety-row--selected' : ''}`}
                        onClick={() => setSelectedRow(i)}>
                        <td data-label="NAME"><strong>{getDisplayName(v)}</strong></td>
                        <td data-label="IRIS ID"><span className="vs-iris-id">{getIrisId(v)}</span></td>
                        <td data-label="ACCESSION"><span className="vs-iris-id">{getAccession(v)}</span></td>
                        <td data-label="SUBPOPULATION">
                          {v.subpopulation ? <span className={`vs-subpop vs-subpop--${normalize(v.subpopulation)}`}>{v.subpopulation}</span> : '—'}
                        </td>
                        <td data-label="COUNTRY">{v.country || '—'}</td>
                        {showTraitCol && <td data-label="MATCHED TRAITS">{renderTraitSummary(v)}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {showPagination && (
                <div className="vs-pagination">
                  <button type="button" className="secondary-btn" disabled={currentPage === 1}
                    onClick={() => handlePageChange(currentPage - 1)}>Previous</button>
                  <span className="vs-pagination__info">
                    Page {currentPage} of {totalPages}
                    <span className="vs-pagination__total"> ({totalVarieties} total)</span>
                  </span>
                  <button type="button" className="secondary-btn" disabled={currentPage === totalPages}
                    onClick={() => handlePageChange(currentPage + 1)}>Next</button>
                </div>
              )}
            </>
          ) : (
            <div className="no-results">
              {searched ? 'No varieties found matching your search.' : 'Enter search criteria and click Search.'}
            </div>
          )}
        </main>
      </div>
    </div>
  );
};

export default VarietySearch;