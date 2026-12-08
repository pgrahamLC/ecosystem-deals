// Market > Map: the Layers panel. Shows how many layers are on, and closes on Escape or a click elsewhere.
(function () {
  function ready() {
    var box = document.getElementById('mv_layers');
    if (!box) return;
    var n = document.getElementById('mv_layers_n');
    var boxes = box.querySelectorAll('input[type=checkbox]');
    function count() {
      var on = 0;
      boxes.forEach(function (b) { if (b.checked) on += 1; });
      if (n) n.textContent = on + ' on';
    }
    box.addEventListener('change', count);
    document.addEventListener('click', function (e) { if (box.open && !box.contains(e.target)) box.open = false; });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && box.open) { box.open = false; var s = box.querySelector('summary'); if (s) s.focus(); }
    });
    count();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
})();
