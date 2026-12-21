(() => {
    if (window.top !== window || typeof ElitePortal === 'undefined') return;

    window.print = () => ElitePortal.postMessage(JSON.stringify({ type: 'print' }));

    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
        if (!this.href.startsWith('blob:') || !/\.xlsx$/i.test(this.download)) {
            return click.call(this);
        }

        const filename = this.download;
        fetch(this.href).then(response => response.blob()).then(blob => {
            if (blob.size > 8 * 1024 * 1024 || blob.size === 0) throw new Error('Invalid file size');

            const reader = new FileReader();
            reader.onerror = reportFailure;
            reader.onload = () => ElitePortal.postMessage(JSON.stringify({
                type: 'excel',
                filename,
                data: reader.result.split(',')[1]
            }));
            reader.readAsDataURL(blob);
        }).catch(reportFailure);
    };

    function reportFailure() {
        ElitePortal.postMessage(JSON.stringify({ type: 'exportFailed' }));
    }
})();
